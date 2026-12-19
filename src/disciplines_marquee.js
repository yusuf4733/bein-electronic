/**
 * Section 3 — Six Disciplines, One Roof Autonomous Horizontal Marquee-Rail.
 * - ZERO vertical scroll lock (pin: false).
 * - ZERO background ghost watermark text.
 * - 6 unique cards (6/6 unique images) gliding smoothly on their own, gently slowing on hover,
 *   with < > arrow buttons and pointer drag support.
 */
import { DISCIPLINES_SIX } from "./data_content.js";

export class DisciplinesMarquee {
  constructor(opts) {
    this.viewport = opts.viewport;
    this.track = opts.track;
    this.prevBtn = opts.prevBtn;
    this.nextBtn = opts.nextBtn;
    this.onNavigate = opts.onNavigate || (() => {});

    this.reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.baseSpeed = this.reducedMotion ? 0 : 48;
    this.hoverSpeed = this.reducedMotion ? 0 : 10;
    this.currentSpeed = this.baseSpeed;
    this.targetSpeed = this.baseSpeed;

    this.offsetX = 0;
    this.loopWidth = 1;
    this.isHovering = false;
    this.isDragging = false;
    this.dragStartX = 0;
    this.dragStartOffset = 0;
    this.dragMoved = 0;
    this.stepMomentum = 0;
    this.visible = true;
    this.rafId = 0;
    this.lastTime = 0;
  }

  init() {
    const buildCard = (item, isClone) => `
      <article class="discipline-card" data-discipline="${item.id}" ${isClone ? 'data-clone="1" aria-hidden="true"' : ""}>
        <a href="${item.target}" class="discipline-link" ${isClone ? 'tabindex="-1"' : ""}>
          <div class="discipline-img-wrap">
            <img data-src="${item.img}" alt="${item.alt}" loading="eager" decoding="async">
          </div>
          <div class="discipline-body">
            <div class="discipline-top">
              <h3 class="discipline-name">${item.name}</h3>
              <span class="discipline-num">${item.num}</span>
            </div>
            <p class="discipline-summary">${item.summary}</p>
            <div class="discipline-scope">${item.scope}</div>
          </div>
        </a>
      </article>
    `;

    this.track.innerHTML =
      DISCIPLINES_SIX.map((d) => buildCard(d, false)).join("") +
      DISCIPLINES_SIX.map((d) => buildCard(d, true)).join("");

    this._measure();
    this._bindEvents();

    this.io=new IntersectionObserver(()=>this.syncVisibility());
    this.io.observe(this.viewport);
    this.loadIo=new IntersectionObserver(([entry])=>{
      if(!entry.isIntersecting)return;
      this.loadIo.disconnect();
      for(const img of this.track.querySelectorAll("img[data-src]")){
        img.src=img.dataset.src;
        img.removeAttribute("data-src");
      }
    },{rootMargin:"500px 0px"});
    this.loadIo.observe(this.viewport);
    document.addEventListener("visibilitychange",()=>this.syncVisibility());
    this.syncVisibility();
  }
  syncVisibility(){
    const r=this.viewport.getBoundingClientRect();
    this.visible=r.bottom>0 && r.top<innerHeight && !document.hidden;
    if(!this.visible){
      cancelAnimationFrame(this.rafId);
      this.rafId=0;
    }else if(!this.rafId){
      this.lastTime=performance.now();
      this._tick(this.lastTime);
    }
  }

  _measure() {
    const cards = Array.from(this.track.querySelectorAll('.discipline-card:not([data-clone="1"])'));
    if (!cards.length) return;
    let total = 0;
    for (const c of cards) {
      total += c.offsetWidth + 24;
    }
    this.loopWidth = Math.max(1, total);
  }

  _wrapOffset(x) {
    const w = this.loopWidth;
    return ((x % w) + w) % w;
  }

  _bindEvents() {
    this.viewport.addEventListener("pointerenter", () => {
      this.isHovering = true;
      this.targetSpeed = this.hoverSpeed;
    });

    this.viewport.addEventListener("pointerleave", () => {
      this.isHovering = false;
      this.isDragging = false;
      this.viewport.classList.remove("is-dragging");
      this.targetSpeed = this.baseSpeed;
    });

    this.viewport.addEventListener("pointerdown", (e) => {
      this.isDragging = true;
      this.dragStartX = e.clientX;
      this.dragStartOffset = this.offsetX;
      this.dragMoved = 0;
      this.viewport.classList.add("is-dragging");
    });

    window.addEventListener("pointermove", (e) => {
      if (!this.isDragging) return;
      const dx = e.clientX - this.dragStartX;
      this.dragMoved = Math.abs(dx);
      this.offsetX = this._wrapOffset(this.dragStartOffset - dx);
      this.track.style.transform = `translate3d(${-this.offsetX.toFixed(2)}px, 0, 0)`;
    });

    window.addEventListener("pointerup", () => {
      if (!this.isDragging) return;
      this.isDragging = false;
      this.viewport.classList.remove("is-dragging");
    });

    this.track.addEventListener("click", (e) => {
      if (this.dragMoved > 8) {
        e.preventDefault();
        return;
      }
      const link = e.target.closest("a.discipline-link");
      if (link) {
        const href = link.getAttribute("href");
        if (href && href.startsWith("#")) {
          e.preventDefault();
          this.onNavigate(href);
        }
      }
    });

    if (this.prevBtn) {
      this.prevBtn.addEventListener("click", () => {
        this.stepMomentum -= 420;
      });
    }

    if (this.nextBtn) {
      this.nextBtn.addEventListener("click", () => {
        this.stepMomentum += 420;
      });
    }

    window.addEventListener("resize", () => this._measure(), { passive: true });
    window.addEventListener("scroll", () => this.syncVisibility(), { passive: true });
  }

  _tick(now) {
    this.rafId = requestAnimationFrame((t) => this._tick(t));
    if (!this.visible || document.hidden) {
      this.lastTime = now;
      return;
    }

    const dt = Math.min(1.0, Math.max(0.001, (now - this.lastTime) * 0.001));
    this.lastTime = now;

    if (!this.isDragging) {
      this.currentSpeed += (this.targetSpeed - this.currentSpeed) * 0.1;
      let delta = this.currentSpeed * dt;
      if (Math.abs(this.stepMomentum) > 0.5) {
        const stepSlice = this.stepMomentum * Math.min(1, dt * 8.5);
        delta += stepSlice;
        this.stepMomentum -= stepSlice;
      } else {
        this.stepMomentum = 0;
      }
      this.offsetX = this._wrapOffset(this.offsetX + delta);
      this.track.style.transform = `translate3d(${-this.offsetX.toFixed(2)}px, 0, 0)`;
    }
  }
}
