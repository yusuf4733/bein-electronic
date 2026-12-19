import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";


import { DisciplinesMarquee } from "./disciplines_marquee.js";
import { FirmwareCodeFilm } from "./code_stage.js";
import { AvionicsDisplacementScene } from "./avionics_displacement_scene.js";
import { QUALITY_STAGES } from "./data_content.js";

gsap.registerPlugin(ScrollTrigger);

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const diag = {
  version: "v8",
  lenisActive: false,
  gsapActive: true,
  sixDisciplinesPinned: false,

  workbench: null,
  boxBuild: null,
  avionics: null,
};
window.__BEIN_V8_DIAG = diag;

// 1. Adaptive Light/Dark Navigation Bar — Zero-Lag Synchronous Polarity Lock (Zero Blind-Spot Frames)
const siteNav = document.getElementById("site-nav");
const menu=document.querySelector("#nav-menu");
const closeMenu=()=>menu.setAttribute("aria-expanded","false");
menu.addEventListener("click",()=>menu.setAttribute("aria-expanded",menu.getAttribute("aria-expanded")!=="true"));
document.addEventListener("click",event=>{if(!menu.contains(event.target))closeMenu()});
document.addEventListener("keydown",event=>{
  if(event.key==="Escape" && menu.getAttribute("aria-expanded")==="true"){
    closeMenu();
    menu.focus();
  }
});
siteNav.addEventListener("focusout",event=>{if(!siteNav.contains(event.relatedTarget))closeMenu()});
const themedSections = Array.from(document.querySelectorAll("[data-theme]"));

function updateNavTheme() {
  if (!siteNav || !themedSections.length) return;
  const navH = siteNav.offsetHeight || 68;
  const probeY = Math.min(92, navH + 12);
  let matchedTheme = null;

  for (const sec of themedSections) {
    const r = sec.getBoundingClientRect();
    if (r.top <= probeY && r.bottom > probeY) {
      matchedTheme = sec.dataset.theme;
      break;
    }
  }

  if (!matchedTheme) {
    // Fallback to nearest section edge if viewport probe is exactly on a hairline boundary
    let bestDist = Infinity;
    for (const sec of themedSections) {
      const r = sec.getBoundingClientRect();
      const d = Math.min(Math.abs(r.top - probeY), Math.abs(r.bottom - probeY));
      if (d < bestDist) {
        bestDist = d;
        matchedTheme = sec.dataset.theme;
      }
    }
  }

  const isLight = matchedTheme === "light";
  siteNav.classList.toggle("is-light", isLight);
  siteNav.dataset.navTheme = isLight ? "light" : "dark";
}

// 2. Weighted Lenis Smooth Scroll + GSAP Ticker Sync + Reading Progress Bar
const progressEl = document.getElementById("scroll-progress");
function updateScrollProgress() {
  if (!progressEl) return;
  const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  const p = Math.max(0, Math.min(1, window.scrollY / max));
  progressEl.style.transform = `scaleX(${p.toFixed(4)})`;
}

let lenis = null;
if (!reducedMotion) {
  lenis = new Lenis({
    duration: 1.18,
    easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
    smoothWheel: true,
    wheelMultiplier: 0.92,
    touchMultiplier: 1.1,
    virtualScroll: ({event}) => !event.defaultPrevented,
  });
  lenis.on("scroll", () => {
    ScrollTrigger.update();
    updateNavTheme();
    updateScrollProgress();
  });
  gsap.ticker.add((time) => {
    lenis.raf(time * 1000);
  });
  gsap.ticker.lagSmoothing(0);
  diag.lenisActive = true;
}
window.addEventListener("scroll", updateScrollProgress, { passive: true });
updateScrollProgress();

function scrollToTarget(selector) {
  const el = typeof selector==="number"?selector:document.querySelector(selector);
  if (el==null) return;
  const offset = 0;
  if (lenis) {
    lenis.scrollTo(el, { offset, duration: 1.18 });
  } else {
    el.scrollIntoView({ behavior: "smooth" });
  }
}

document.querySelectorAll('a[href^="#"]').forEach((anchor) => {
  anchor.addEventListener("click", (e) => {
    const href = anchor.getAttribute("href");
    if (href && href.length > 1 && document.querySelector(href)) {
      e.preventDefault();
      scrollToTarget(href);
    }
  });
});

// 3. Hero Autoplay Video + on.energy Blur-Reveal Entrance
const heroVideo = document.getElementById("hero-video");
// Only the scene budget expires. A slow or blocked video keeps its poster.
diag.heroWaitStart = performance.now();
const heroReady = new Promise(resolve => {
  if (!heroVideo || heroVideo.readyState >= 3) return resolve("ready");
  const playable = () => {
    clearTimeout(timer);
    resolve("canplay");
  };
  const timer = setTimeout(() => {
    heroVideo.removeEventListener("canplay", playable);
    resolve("timeout");
  }, 350 - 35); // Reserve two display frames for a busy event loop.
  heroVideo.addEventListener("canplay", playable, {once:true});
});
if (heroVideo) {
  const reveal = () => heroVideo.classList.add("is-playing");
  if (heroVideo.readyState >= 3) reveal();
  else {
    heroVideo.addEventListener("canplay", reveal, {once:true});
    heroVideo.addEventListener("playing", reveal, {once:true});
  }
  heroVideo.muted = true;
  heroVideo.play().catch(() => {});
}

if (!reducedMotion) {
  gsap.fromTo(
    ".hero-line",
    { y: 36, opacity: 0, filter: "blur(8px)" },
    {
      y: 0,
      opacity: 1,
      filter: "blur(0px)",
      duration: 1.05,
      stagger: 0.14,
      ease: "power3.out",
      clearProps: "filter,transform",
    }
  );
  gsap.fromTo(
    ".hero-footer-bar",
    { y: 20, opacity: 0 },
    { y: 0, opacity: 1, duration: 0.9, delay: 0.28, ease: "power2.out", clearProps: "transform" }
  );
}

// 4. Section 2: on.energy Editorial Intro Word-by-Word Copy-Reveal
const introCopy = document.getElementById("intro-copy");
if (introCopy && !reducedMotion) {
  const words = introCopy.textContent.trim().split(/\s+/);
  introCopy.innerHTML = words.map((w) => `<span class="reveal-word">${w}</span>`).join(" ");
  const wordEls = introCopy.querySelectorAll(".reveal-word");
  gsap.set(wordEls, { opacity: 0.68 });
  gsap.to(wordEls, {
    opacity: 1,
    stagger: 0.04,
    ease: "none",
    scrollTrigger: {
      trigger: "#intro",
      start: "top 80%",
      end: "top 16%",
      scrub: true,
    },
  });
}

// 4B. Special-Technique Vertical Scroll & Section Transition Choreography (GPU-Only, Zero Pin Traps)
if (!reducedMotion) {
  // (a) Hero Physical Curtain Exit — cinema scale-drift + smooth content lift as Section 2 rises over it
  gsap.to(".hero-media-layer", {
    yPercent: 12,
    scale: 1.07,
    ease: "none",
    scrollTrigger: {
      trigger: "#hero",
      start: "top top",
      end: "bottom top",
      scrub: true,
    },
  });
  gsap.to(".hero-content", {
    y: -58,
    opacity: 0.14,
    ease: "none",
    scrollTrigger: {
      trigger: "#hero",
      start: "top top",
      end: "bottom top",
      scrub: true,
    },
  });

  // (b) Editorial Pillars staggered architectural ascent
  const pillars = document.querySelectorAll(".pillar-item");
  if (pillars.length) {
    gsap.from(pillars, {
      y: 28,
      opacity: 0,
      duration: 0.85,
      stagger: 0.1,
      ease: "power3.out",
      clearProps: "transform,opacity",
      scrollTrigger: {
        trigger: ".pillars-grid",
        start: "top 86%",
        once: true,
        fastScrollEnd: true,
      },
    });
  }

  // (c) Typographic Baseline Mask Reveals across all major section titles
  document.querySelectorAll(".section-title, .firmware h2, .avionics-title, .footer-headline").forEach((heading) => {
    gsap.from(heading, {
      y: 28,
      opacity: 0,
      clipPath: "inset(0 0 100% 0)",
      duration: 0.9,
      ease: "power3.out",
      clearProps: "transform,opacity,clipPath",
      scrollTrigger: {
        trigger: heading,
        start: "top 89%",
        once: true,
        fastScrollEnd: true,
      },
    });
  });

  // (d) Subtitles & dark studio headers subtle lift
  document.querySelectorAll(".section-subtitle, .firmware p:last-child, .avionics-desc").forEach((sub) => {
    gsap.from(sub, {
      y: 18,
      opacity: 0,
      duration: 0.78,
      delay: 0.08,
      ease: "power2.out",
      clearProps: "transform,opacity",
      scrollTrigger: {
        trigger: sub,
        start: "top 91%",
        once: true,
        fastScrollEnd: true,
      },
    });
  });

  // (e) 3D Cleanroom Stages atmospheric entrance (never blocks WebGL interaction)
  document.querySelectorAll(".workbench-stage-wrap, .box-stage-wrap").forEach((stageEl) => {
    gsap.from(stageEl, {
      y: 26,
      opacity: 0.25,
      duration: 0.92,
      ease: "power3.out",
      clearProps: "transform,opacity",
      scrollTrigger: {
        trigger: stageEl,
        start: "top 88%",
        once: true,
        fastScrollEnd: true,
      },
    });
  });

  // (f) Firmware section depth drift over live code film
  const fwContent = document.querySelector(".firmware .container");
  if (fwContent) {
    gsap.fromTo(fwContent, { y: 30 }, {
      y: -24,
      ease: "none",
      scrollTrigger: {
        trigger: "#code-film",
        start: "top bottom",
        end: "bottom top",
        scrub: true,
      },
    });
  }

  // (g) Avionics Interceptor Drone full-bleed stage depth parallax
  const avStage = document.querySelector(".avionics-media-stage");
  if (avStage) {
    gsap.fromTo(avStage, { yPercent: -6, scale: 1.06 }, {
      yPercent: 6,
      scale: 1.0,
      ease: "none",
      scrollTrigger: {
        trigger: "#avionics",
        start: "top bottom",
        end: "bottom top",
        scrub: true,
      },
    });
  }

  // (h) 4 Bespoke Product Cards curtain clip + studio image scale settle
  const cards = document.querySelectorAll(".platforms article");
  cards.forEach((card, idx) => {
    gsap.from(card, {
      y: 34,
      opacity: 0,
      duration: 0.85,
      delay: (idx % 2) * 0.1,
      ease: "power3.out",
      clearProps: "transform,opacity",
      scrollTrigger: {
        trigger: card,
        start: "top 88%",
        once: true,
        fastScrollEnd: true,
      },
    });
    const img = card.querySelector("img");
    if (img) {
      gsap.from(img, {
        scale: 1.08,
        duration: 1.05,
        delay: (idx % 2) * 0.1,
        ease: "power3.out",
        clearProps: "transform",
        scrollTrigger: {
          trigger: card,
          start: "top 88%",
          once: true,
          fastScrollEnd: true,
        },
      });
    }
  });

  // (i) Verification & Testing inspection rows staggered entrance
  const qRows = document.querySelectorAll("#quality-ledger .ledger-row");
  if (qRows.length) {
    gsap.from(qRows, {
      y: 20,
      opacity: 0,
      duration: 0.72,
      stagger: 0.07,
      ease: "power3.out",
      clearProps: "transform,opacity",
      scrollTrigger: {
        trigger: "#quality-ledger",
        start: "top 86%",
        once: true,
        fastScrollEnd: true,
      },
    });
  }
}

// 5. Section 3: Six Disciplines Autonomous Horizontal Marquee (pin = false)
const marquee = new DisciplinesMarquee({
  viewport: document.getElementById("disciplines-marquee"),
  track: document.getElementById("disciplines-track"),
  prevBtn: document.getElementById("rail-prev"),
  nextBtn: document.getElementById("rail-next"),
  onNavigate: scrollToTarget,
});
marquee.init();

let workbench, boxScene;
async function setupScenes() {
  diag.heroGate = await heroReady;
  diag.heroGateEnd = performance.now();
  const [{PcbWorkbenchScene},{BoxAnatomyScene}] = await Promise.all([
    import("./pcb_workbench_scene.js"), import("./box_anatomy_scene.js")
  ]);
  // 6. Section 4: 3D Scene A — Interactive PCB Workbench (Obsidian Studio + TSL Copper/Cobalt Pulse)
  const wbRefEl = document.getElementById("wb-ref");
  const wbPkgEl = document.getElementById("wb-pkg");
  const wbTitleEl = document.getElementById("wb-title");
  const wbNoteEl = document.getElementById("wb-note");

  workbench = new PcbWorkbenchScene({
    host: document.getElementById("workbench-canvas-host"),
    staticFallback: document.getElementById("workbench-static-fallback"),
    onInspect(info) {
      document.getElementById("pcb-mode").textContent = workbench.routingBoard ? "BE-CC-01-A3" : "Reference board";
      document.getElementById("workbench-canvas-host").setAttribute("aria-label", workbench.routingBoard ? "BE-CC-01-A3 interactive routing circuit" : "Interactive reference PCB");

      if (wbRefEl) wbRefEl.textContent = info.ref;
      if (wbPkgEl) wbPkgEl.textContent = info.pkg;
      if (wbTitleEl) wbTitleEl.textContent = info.title;
      wbNoteEl.textContent = info.note;
      document.getElementById("wb-check").textContent=info.check;
      document.getElementById("wb-why").textContent=info.why;
    },
  });

  const liftBtn = document.getElementById("wb-lift-btn");
  const wbResetBtn = document.getElementById("wb-reset-btn");

  if (liftBtn) {
    liftBtn.addEventListener("click", () => workbench.liftNextSample());
  }
  const wbPanBtn = document.getElementById("wb-pan-btn");
  if (wbPanBtn) {
    workbench.onNavModeChange = mode => wbPanBtn.setAttribute("aria-pressed", String(mode === "pan"));
    wbPanBtn.addEventListener("click", () => workbench.setNavigationMode?.(workbench.navMode === "pan" ? "orbit" : "pan"));
  }
  wbResetBtn.addEventListener("click",()=>{ workbench.setNavigationMode?.("orbit"); workbench.resetView(); });
  document.getElementById("wb-zoom-in").onclick=()=>workbench.zoomBy(1/1.35);
  document.getElementById("wb-zoom-out").onclick=()=>workbench.zoomBy(1.35);

  let layerNotes={
    layer_lid:"The anodized aluminum lid bolts to the base to protect the board stack.",
    layer_aux_power:"Standoffs keep the auxiliary supply clear of the carrier board.",
    layer_harness:"An eight-pin harness connects the power stage to the carrier.",
    layer_main_pcb:"The carrier board routes control signals to the enclosure connectors.",
    layer_base:"Machined aluminum mounting points locate the stack against the panel openings."
  };

  // 7. Section 5: 3D Scene B — Real 3D Exploded Box Build Anatomy (Flush Closed -> Full-Stack Exploded)
  const layerItems = Array.from(document.querySelectorAll(".box-layer-item"));
  const slider = document.getElementById("box-scrub");
  boxScene = new BoxAnatomyScene({
    host: document.getElementById("box-canvas-host"),
    staticFallback: document.getElementById("box-static-fallback"),
    onLayers(specs, isRoutingBox) {
      if (isRoutingBox) layerNotes = Object.fromEntries(specs.map(s => [s.id, s.note]));
      layerItems.forEach((item, i) => {
        item.dataset.layer = specs[i].id;
        item.querySelector(".layer-name").textContent = specs[i].label;
      });
      document.getElementById("box-mode").textContent = isRoutingBox ? "BE-CC-01-A3" : "Reference assembly";
    },
    onLayerHighlight(layerId) {
      document.getElementById("box-note").textContent=layerNotes[layerId]||"Select a layer to inspect its connections.";
      for (const el of layerItems) {
        el.classList.toggle("is-active", el.dataset.layer === layerId);
        el.setAttribute("aria-pressed", el.dataset.layer === layerId);
      }
    },
    onLayerHover(layerId) {
      for (const el of layerItems) {
        el.classList.toggle("is-hovered", Boolean(layerId) && el.dataset.layer === layerId);
      }
    },
    onProgress(value) {
      slider.value = Math.round(value*100);
      document.getElementById("box-percent").value=slider.value+"%";
    }
  });
  slider.oninput=()=>boxScene.scrub(Number(slider.value)/100);
  const boxPanBtn = document.getElementById("box-pan-btn");
  if (boxPanBtn) {
    boxScene.onNavModeChange = mode => boxPanBtn.setAttribute("aria-pressed", String(mode === "pan"));
    boxPanBtn.addEventListener("click", () => boxScene.setNavigationMode?.(boxScene.navMode === "pan" ? "orbit" : "pan"));
  }
  document.getElementById("box-reset-btn").onclick=()=>{ boxScene.setNavigationMode?.("orbit"); boxScene.resetView(); };
  document.getElementById("box-zoom-in")?.addEventListener("click",()=>boxScene.zoomBy(1/1.35));
  document.getElementById("box-zoom-out")?.addEventListener("click",()=>boxScene.zoomBy(1.35));
  layerItems.forEach(item=>item.onclick=()=>boxScene.focusLayer(item.dataset.layer));

  window.__BEIN_V8={workbench,boxScene,codeFilm,marquee};
  for(const scene of [workbench,boxScene])nearScenes.observe(scene.host);
  if (typeof requestIdleCallback === "function") {
    requestIdleCallback(prewarmBoxAndQuality, { timeout: 600 });
  } else {
    setTimeout(prewarmBoxAndQuality, 250);
  }
}

const codeFilm=new FirmwareCodeFilm(document.getElementById("firmware-stream"));

// 9. Section 7: Full-Screen Avionics Video + WebGL Video-Displacement Shader
const avionicsScene = new AvionicsDisplacementScene({
  canvas: document.getElementById("avionics-displacement-canvas"),
  video: document.getElementById("avionics-video"),
  section: document.getElementById("avionics"),
});

const avVideo=document.getElementById("avionics-video");
const preload=new IntersectionObserver(([entry])=>{
  if(!entry.isIntersecting)return;
  preload.disconnect();
  // Avoid allocating an unrelated GL context during the hero reveal.
  heroReady.then(() => { diag.avionics = avionicsScene.init(); });
  avVideo.poster=avVideo.dataset.poster;
  avVideo.preload="auto";
  for(const src of avVideo.querySelectorAll("source"))src.src=src.dataset.src;
  avVideo.load();
  if(avVideo.dataset.visible==="true")avVideo.play().catch(()=>{});
},{rootMargin:"700px"});
preload.observe(avVideo);
for(const video of document.querySelectorAll("video")){
  const playback=()=>{
    if(!document.hidden && video.dataset.visible==="true" && video.querySelector("source[src]"))
      video.play().catch(()=>{});
    else video.pause();
  };
  new IntersectionObserver(([entry])=>{
    video.dataset.visible=String(entry.isIntersecting);
    playback();
  }).observe(video);
  document.addEventListener("visibilitychange",playback);
}
let assetsPromise = null;
let boxPrewarmed = false;
function fetchAssetsOnce() {
  if (!assetsPromise) {
    assetsPromise = fetch("./api/v8-assets.json").then((r) => r.json());
  }
  return assetsPromise;
}

function prewarmBoxAndQuality() {
  // 1. Pre-warm Box Build GLB into browser HTTP cache right after FCP (idle)
  if (!boxPrewarmed) {
    boxPrewarmed = true;
    fetchAssetsOnce()
      .then((a) => {
        if (a && a.box) {
          fetch(a.box, { priority: "low", cache: "force-cache" }).catch(() => {});
        }
      })
      .catch(() => {});
  }
  // 2. Pre-decode all 5 Verification & Testing WebP layers into memory for 0ms instant switch
  document.querySelectorAll("#quality-preview-media .quality-preview-layer").forEach((img) => {
    if (typeof img.decode === "function") {
      img.decode().catch(() => {});
    }
  });
}

let threeBooted = false;
async function bootThreeScenes(){
  if (threeBooted) return;
  threeBooted = true;
  diag.assets=await fetchAssetsOnce();
  diag.timings={};
  const jobs=[[workbench,"workbench"],[boxScene,"boxBuild"]];
  await Promise.allSettled(jobs.map(async ([scene,key])=>{
    scene.files=diag.assets;
    const timing=diag.timings[key]={start:performance.now()};
    try{diag[key]=await scene.init()}
    catch(error){
      scene._showStatic();
      diag[key]={ready:false,error:String(error)};
      console.error(error);
    }finally{timing.end=performance.now()}
  }));
}
const nearScenes=new IntersectionObserver(entries=>{
  if(!entries.some(entry=>entry.isIntersecting))return;
  nearScenes.disconnect();
  bootThreeScenes();
},{rootMargin:"1800px 0px"});
setupScenes();
document.fonts.ready.then(()=>ScrollTrigger.refresh());

// Synchronized programmatic scroll helper (keeps Lenis, ScrollTrigger, Navbar, Marquee, Code Film & 3D scenes 100% locked)
window.__BEIN_V8_SCROLL_TO = (selector) => {
  const el = typeof selector==="number"?selector:document.querySelector(selector);
  if (el==null) return;
  if (lenis) {
    lenis.scrollTo(el, { immediate: true, force: true });
  } else {
    if(typeof el==="number")scrollTo(0,el);else el.scrollIntoView({ behavior: "instant", block: "start" });
  }
  ScrollTrigger.update();
  updateNavTheme();
  marquee.syncVisibility();
  codeFilm.syncVisibility();
  workbench?.syncVisibility();
  boxScene?.syncVisibility();
  window.dispatchEvent(new Event("scroll"));
};

window.addEventListener("scroll", updateNavTheme, { passive: true });
window.addEventListener("resize", updateNavTheme, { passive: true });
updateNavTheme();

// 10. Section 8A: on.energy 'list light' Interactive Verification & Testing Editorial Preview (0ms Preloaded Crossfade)
const qualityRows = Array.from(document.querySelectorAll("#quality-ledger .ledger-row"));
const qualityLayers = Array.from(document.querySelectorAll("#quality-preview-media .quality-preview-layer"));
const qPreviewPill = document.getElementById("quality-preview-pill");
const qPreviewMethod = document.getElementById("quality-preview-method");
const qPreviewTitle = document.getElementById("quality-preview-title");
const qPreviewCheck = document.getElementById("quality-preview-check");
const stageById = new Map(QUALITY_STAGES.map((st) => [st.id, st]));

let activeQualityStageId =
  qualityLayers.find((img) => img.classList.contains("is-active"))?.dataset.stage || "reflow";
let qualityCleanupTimer = 0;

function activateQualityStage(stageId) {
  const stage = stageById.get(stageId);
  if (!stage || stageId === activeQualityStageId) return;
  const prevStageId = activeQualityStageId;
  activeQualityStageId = stageId;

  if (qualityCleanupTimer) {
    clearTimeout(qualityCleanupTimer);
    qualityCleanupTimer = 0;
  }

  for (const row of qualityRows) {
    const active = row.dataset.stage === stageId;
    row.classList.toggle("is-active", active);
    row.setAttribute("aria-pressed", active ? "true" : "false");
  }

  let nextImg = null;
  for (const img of qualityLayers) {
    const id = img.dataset.stage;
    img.style.transition = "";
    img.style.opacity = "";
    if (id === stageId) {
      nextImg = img;
      img.classList.remove("is-previous");
    } else if (id === prevStageId) {
      img.classList.remove("is-active");
      img.classList.add("is-previous");
    } else {
      img.classList.remove("is-active", "is-previous");
    }
  }

  if (nextImg) {
    if (reducedMotion) {
      nextImg.classList.add("is-active");
    } else {
      // Seed immediate visible positive opacity on the promoted compositor layer before starting the 180ms fade
      nextImg.style.transition = "none";
      nextImg.style.opacity = "0.18";
      nextImg.classList.add("is-active");
      void nextImg.offsetWidth;
      nextImg.style.transition = "";
      nextImg.style.opacity = "";
    }
  }

  qualityCleanupTimer = window.setTimeout(() => {
    qualityCleanupTimer = 0;
    for (const img of qualityLayers) {
      if (img.dataset.stage !== activeQualityStageId) {
        img.classList.remove("is-previous");
      }
    }
  }, 210);

  if (qPreviewPill) qPreviewPill.textContent = `STAGE ${stage.num} / 05`;
  if (qPreviewMethod) qPreviewMethod.textContent = stage.method;
  if (qPreviewTitle) qPreviewTitle.textContent = stage.name;
  if (qPreviewCheck) qPreviewCheck.textContent = stage.checkpoint;
}

qualityRows.forEach((row) => {
  const id = row.dataset.stage;
  if (matchMedia("(hover: hover)").matches) row.addEventListener("pointermove", () => activateQualityStage(id));
  row.addEventListener("click", () => activateQualityStage(id));
  row.addEventListener("focus", () => activateQualityStage(id));
  row.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      activateQualityStage(id);
    }
  });
});

// 11. Section 8B: North York RFQ Form (Local Validation Only — Zero Outbound Network Requests)
const rfqForm = document.getElementById("rfq-form");
const rfqStatus = document.getElementById("rfq-status");
if (rfqForm && rfqStatus) {
  rfqForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = (document.getElementById("rfq-name")?.value || "").trim();
    const email = (document.getElementById("rfq-email")?.value || "").trim();
    const notes = (document.getElementById("rfq-notes")?.value || "").trim();

    if (!name || !email || !document.getElementById("rfq-email").validity.valid || !notes) {
      rfqStatus.textContent = "Please enter your name, work email, and project scope.";
      return;
    }

    const selection=id=>document.getElementById(id).selectedOptions[0].textContent;
    const brief=[name,email,selection("rfq-discipline"),selection("rfq-inputs"),"",notes].join("\n");
    const link=document.createElement("a");
    const url=URL.createObjectURL(new Blob([brief],{type:"text/plain;charset=utf-8"}));
    link.href=url;
    link.download="engineering-brief.txt";
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),5000);
    rfqStatus.textContent="Your brief is ready. Attach engineering-brief.txt in WhatsApp to request a review.";
  });
}

// 11. Section 7B: Custom Hardware & Platforms — Smooth Staggered Multi-Slide Reels
(function initPlatformReels() {
  const showcase = document.getElementById("platforms-showcase");
  if (!showcase) return;
  const cards = Array.from(showcase.querySelectorAll(".platform-card"));
  if (!cards.length) return;

  let inView = false;
  const controllers = cards.map((card, cardIdx) => {
    const slides = Array.from(card.querySelectorAll(".reel-slide"));
    const dotsWrap = card.querySelector(".reel-dots");
    const dwell = Number(card.dataset.dwell) || (4600 + cardIdx * 400);
    let idx = 0;
    let paused = false;
    let timer = 0;

    const dots = slides.map((_, sIdx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "reel-dot" + (sIdx === 0 ? " is-active" : "");
      btn.setAttribute("aria-label", `Slide ${sIdx + 1} of ${slides.length}`);
      btn.setAttribute("aria-selected", String(sIdx === 0));
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        show(sIdx);
        schedule();
      });
      dotsWrap?.appendChild(btn);
      return btn;
    });

    function show(next) {
      idx = (next + slides.length) % slides.length;
      slides.forEach((im, i) => im.classList.toggle("is-active", i === idx));
      dots.forEach((d, i) => {
        d.classList.toggle("is-active", i === idx);
        d.setAttribute("aria-selected", String(i === idx));
      });
    }

    function stop() {
      if (timer) { clearTimeout(timer); timer = 0; }
    }

    function schedule(initialDelay) {
      stop();
      if (reducedMotion || !inView || paused || slides.length < 2) return;
      timer = setTimeout(() => {
        show(idx + 1);
        schedule();
      }, initialDelay ?? dwell);
    }

    card.addEventListener("pointerenter", () => { paused = true; stop(); });
    card.addEventListener("pointerleave", () => { paused = false; schedule(dwell * 0.7); });
    card.addEventListener("focusin", () => { paused = true; stop(); });
    card.addEventListener("focusout", () => { paused = false; schedule(dwell * 0.7); });

    return { schedule, stop, cardIdx };
  });

  const io = new IntersectionObserver((entries) => {
    inView = entries.some((e) => e.isIntersecting) && !document.hidden;
    if (inView) {
      // Stagger initial transitions so cards glide sequentially, never flashing together
      controllers.forEach((c) => c.schedule(2400 + c.cardIdx * 1150));
    } else {
      controllers.forEach((c) => c.stop());
    }
  }, { rootMargin: "120px 0px" });
  io.observe(showcase);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) controllers.forEach((c) => c.stop());
    else if (inView) controllers.forEach((c) => c.schedule());
  });
})();
