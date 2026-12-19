import {installStage} from "./stage.js";
import * as THREE from "three/webgpu";
import { uniform, positionLocal, sin, mix, color, float, pow } from "three/tsl";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  createStudioRenderer,
  getGltfLoader,
  applyStudioEnvironment,
  calibrateCleanroomMaterials,
} from "./three_engine.js";
import { Gripper, footprint } from "./grip.js";
import { inspect, classCodeFor } from "./inspection.js";

const ease = t => { t=THREE.MathUtils.clamp(t,0,1); return t*t*(3-2*t) };
const vec=()=>new THREE.Vector3();

export class PcbWorkbenchScene {
  constructor(opts) {
    this.host = opts.host;
    this.staticFallback = opts.staticFallback;
    this.onInspect = opts.onInspect || (() => {});
    this.reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    this.liftSeqIdx = 0;
    this.visible = false;
    this.disposed = false;
    this.rafId = 0;

    this.uTime = uniform(0.0);
    this.uPulseBoost = uniform(1.0);
    this.glslMaterials = [];

    this.emissiveMap = new Map();
    this.selectableMap = new Map();
    this.coverOf = new Map();
    this.parkedCover = null;
    this.pickMeshes = [];
    this.activeNodes = new Set(["LED_PWR", "LED_STAT", "COMM_Header_J4", "UART_Comm_Trace", "CAN_Bus_Trace"]);

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.pointerDownPos = new THREE.Vector2();

    this.liftState = {
      phase: "idle",
      startMs: 0,
      entry: null,
      liftHeight: 0.022,
      homePos: new THREE.Vector3(),
      targetPos: new THREE.Vector3(),
    };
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
    this.camera = new THREE.PerspectiveCamera(34, w / h, 0.002, 10.0);
    this.defaultCamPos = new THREE.Vector3(0.015, 0.122, 0.138);
    this.defaultTarget = new THREE.Vector3(-0.004, 0.005, 0.004);
    this.camera.position.copy(this.defaultCamPos);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.rotateSpeed = 0.92;
    this.controls.panSpeed = 1.15;
    this.controls.screenSpacePanning = true;
    this.controls.enablePan = true;
    this.controls.enableZoom = false;
    this.controls.addEventListener("start",()=>{ this.moving=false; this.targetGoal=null; this.zoomGoal=null; });
    this.controls.minPolarAngle = 0.04;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.target.copy(this.defaultTarget);
    this.controls.update();

    await applyStudioEnvironment(this.scene, this.renderer, this.files.hdr);
    this._setupLights();
    await this._loadModels();
    this._bindEvents();

    installStage(this,(now,dt)=>{
      const sec=now*.001;
      this.uTime.value=sec;
      for(const gm of this.glslMaterials)gm.uniforms.uTime.value=sec;
      const lifting=this.liftState.entry && this.liftState.phase!=="hold";
      if(lifting)this._updateTweezers(now);
      this._updateEmissives(sec);
      if(this.moving){
        const f=this.reducedMotion?1:1-Math.exp(-.006*Math.max(1,now-this.lastCam));
        this.controls.target.lerp(this.focusTarget,f);
        this.camera.position.lerp(this.focusPos,f);
        this.lastCam=now;
        if(this.camera.position.distanceTo(this.focusPos)<.00001){
          this.moving=false;
          this.camera.position.copy(this.focusPos);
          this.controls.target.copy(this.focusTarget);
        }
      }
      return lifting || this.moving;
    });

    return {
      ready: true,
      backendType: this.backendType,
      shaderMode: this.isNodeRenderer ? "TSL-NodeMaterial" : "GLSL-ShaderMaterial",
      selectableCount: this.selectableMap.size,
    };
  }

  syncVisibility() {
    if (!this.host) return;
    const r = this.host.getBoundingClientRect();
    this.visible = r.bottom > 0 && r.top < innerHeight;
    this.dirty=true;
  }

  _showStatic() {
    this.host.style.display = "none";
    if (this.staticFallback) this.staticFallback.classList.add("is-active");
  }

  _setupLights() {
    // Low obsidian ambient bounce so dark studio shadows remain deep and dramatic
    const hemi = new THREE.HemisphereLight(0x46546b, 0x090b10, 0.42);
    this.scene.add(hemi);

    // 1. Primary Specular Key Light (crisp warm-white grazing highlight across solder fillets & copper pads)
    const key = new THREE.DirectionalLight(0xfff5e6, 3.6);
    key.position.set(0.20, 0.32, 0.24);
    this.scene.add(key);

    // 2. Precision Titanium Rim Light (carves crisp metallic silhouette and IC leads against #0B0D11)
    const rim = new THREE.DirectionalLight(0xdce8ff, 2.75 * .8);
    rim.position.set(-0.39, 0.16, -0.22);
    this.scene.add(rim);

    // 3. Subtle Copper/Warm Side Fill (brings out gold ENIG pads & copper sheen without flattening shadows)
    const fill = new THREE.DirectionalLight(0xffdec0, 1.05);
    fill.position.set(-0.18, 0.14, 0.20);
    this.scene.add(fill);
  }

  _createTracePulseMaterial() {
    if (this.isNodeRenderer) {
      const mat = new THREE.MeshPhysicalNodeMaterial({
        color: 0xd9843b,
        metalness: 0.92,
        roughness: 0.20,
        clearcoat: 0.55,
        clearcoatRoughness: 0.18,
      });
      mat.envMapIntensity = 2.0;

      const waveA = sin(positionLocal.x.mul(135.0).add(positionLocal.z.mul(85.0)).sub(this.uTime.mul(5.8)))
        .mul(0.5)
        .add(0.5);
      const waveB = sin(positionLocal.x.mul(-95.0).add(positionLocal.z.mul(110.0)).sub(this.uTime.mul(4.2)))
        .mul(0.5)
        .add(0.5);
      const pulse = pow(waveA, float(4.0)).add(pow(waveB, float(6.0)).mul(0.65)).mul(this.uPulseBoost);
      const copperCobalt = mix(color(0xf59e0b), color(0x3b82f6), waveA);
      const sheen = mix(copperCobalt, color(0x7dd3fc), pow(waveB, float(3.0)));
      mat.emissiveNode = sheen.mul(pulse.mul(2.85).add(0.62));
      return mat;
    }

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
      },
      vertexShader: `
        varying vec3 vPos;
        void main() {
          vPos = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        varying vec3 vPos;
        void main() {
          float wa = sin(vPos.x * 135.0 + vPos.z * 85.0 - uTime * 5.8) * 0.5 + 0.5;
          float wb = sin(-vPos.x * 95.0 + vPos.z * 110.0 - uTime * 4.2) * 0.5 + 0.5;
          float p = pow(wa, 4.0) + pow(wb, 6.0) * 0.65;
          vec3 col = mix(vec3(0.90, 0.54, 0.24), vec3(0.23, 0.51, 0.96), wa);
          col = mix(col, vec3(0.49, 0.83, 0.99), pow(wb, 3.0));
          gl_FragColor = vec4(col * (0.55 + p * 1.9), 1.0);
        }
      `,
    });
    this.glslMaterials.push(mat);
    return mat;
  }

  async _loadModels() {
    const loader = getGltfLoader();
    const [pcbGltf, twGltf, manifest] = await Promise.all([
      loader.loadAsync(this.files.pcb), loader.loadAsync(this.files.jaws),
      fetch(this.files.manifest).then(r=>r.json())
    ]);
    this.manifest=manifest;
    this.routingBoard=this.files.pcb.includes("pcb_bein_cc01_v8.glb");
    this.pcbRoot = pcbGltf.scene;
    calibrateCleanroomMaterials(this.pcbRoot, { isBoxBuild: false });

    const rawBox = new THREE.Box3().setFromObject(this.pcbRoot);
    const rawCenter = rawBox.getCenter(new THREE.Vector3());
    const rawSize = rawBox.getSize(new THREE.Vector3());
    this.pcbRoot.position.set(-rawCenter.x, -rawBox.min.y, -rawCenter.z);
    this.scene.add(this.pcbRoot);
    this.pcbRoot.updateMatrixWorld(true);

    this.span=Math.max(rawSize.x,rawSize.z);
    this.controls.minDistance=this.span*.16;
    this.controls.maxDistance=this.span*2.55;
    this.overviewDistance=this.span*1.38;
    this.boardHalfX=rawSize.x*.5;
    this.boardHalfZ=rawSize.z*.5;
    this._frame();
    const tracePulseMat = this._createTracePulseMaterial();

    this.pcbRoot.traverse(node=>{
      const nm=node.name;
      if(/_Trace|^TRACE_/i.test(nm))node.traverse(c=>{if(c.isMesh)c.material=tracePulseMat});
      if(manifest.statusLedNodes?.includes(nm)){
        // Shared GLB colors must not couple independently driven indicators.
        const lenses=[];
        node.traverse(m=>{
          if(m.isMesh && /Mat_LED_/i.test(m.material.name)){
            m.material=m.material.clone();
            lenses.push(m);
          }
        });
        this.emissiveMap.set(nm,lenses);
      }else if(!manifest.statusLedNodes && /^(LED_|COMM_Header|PWM_Terminal)/.test(nm)){
        const meshes=[];
        node.traverse(c=>{if(c.isMesh)meshes.push(c)});
        this.emissiveMap.set(nm,meshes);
      }
    });
    this.proxies=[];
    const proxyMaterial=new THREE.MeshBasicMaterial({visible:false,side:THREE.DoubleSide});
    const templates=manifest.classTemplates||{};
    if(manifest.statusLedNodes?.length){
      this.activeNodes=new Set(manifest.statusLedNodes);
    }
    const rows=manifest.components||manifest.parts||manifest;
    const manifestParts=rows.filter(m=>m.selectable!==false && m.liftable!==false);
    const registeredNodes=new Set();
    const entries=[];
    for(const item of manifestParts){
      const name=item.nodeName||item.node_name||item.node||item.name;
      const node=this.pcbRoot.getObjectByName(name);
      if(!node)throw Error("Missing component "+name);
      registeredNodes.add(node);
      entries.push({item,node,name});
    }
    // Dynamically discover any top-level CMP_* group missing from the manifest using classTemplates.
    const hasRegisteredAncestor=n=>{
      let p=n.parent;
      while(p && p!==this.pcbRoot){
        if(registeredNodes.has(p))return true;
        p=p.parent;
      }
      return false;
    };
    this.pcbRoot.traverse(node=>{
      if(!/^CMP_/.test(node.name) || registeredNodes.has(node) || hasRegisteredAncestor(node))return;
      let hasMesh=false;
      node.traverse(c=>{if(c.isMesh)hasMesh=true});
      if(!hasMesh)return;
      const ref=node.name.replace(/^CMP_/,"").split("_")[0];
      const code=classCodeFor({nodeName:node.name,ref});
      const tpl=code?templates[code]:null;
      registeredNodes.add(node);
      entries.push({
        item:{ref,nodeName:node.name,classCode:code,liftHeightMm:tpl?.liftHeightMm||16},
        node,name:node.name
      });
    });
    this.parts=entries.map(e=>e.item);
    for(const {item,node,name} of entries){
      const ref=item.ref||item.designator||name;
      const shape=footprint(node);
      const meshes=[];
      node.traverse(m=>{
        if(!m.isMesh)return;
        m.userData.refName=ref;
        this.pickMeshes.push(m);
        meshes.push(m);
      });
      const proxy=new THREE.Mesh(new THREE.BoxGeometry(Math.max(.004,shape.width+.001),
        Math.max(.002,shape.height),Math.max(.004,shape.depth+.001)),proxyMaterial);
      proxy.userData.refName=ref;
      proxy.position.copy(shape.center);
      proxy.rotation.y=Math.atan2(-shape.axis.z,shape.axis.x);
      this.proxies.push(proxy);
      this.scene.add(proxy);
      proxy.updateMatrixWorld(true);
      const worldBox=new THREE.Box3().setFromObject(node,true);
      this.selectableMap.set(ref,{ref,node,meshes,proxy,item,...shape,worldBox,
        homePos:node.position.clone(),homeWorld:node.getWorldPosition(vec())});
    }
    // Automatically detect covered components (e.g. U11 under SH1 EMI shield, Q1..Q3 under HS1 heatsink).
    const allEntries=Array.from(this.selectableMap.values());
    for(const inner of allEntries){
      for(const cover of allEntries){
        if(cover===inner)continue;
        if(cover.height<=inner.height*1.8)continue;
        if(cover.width*cover.depth<=inner.width*inner.depth*3)continue;
        const b=cover.worldBox;
        if(inner.center.x>=b.min.x && inner.center.x<=b.max.x &&
           inner.center.z>=b.min.z && inner.center.z<=b.max.z &&
           b.max.y>=inner.worldBox.max.y-.0005){
          this.coverOf.set(inner.ref,cover.ref);
          break;
        }
      }
    }
    const heroOrder=this.routingBoard ? ["U1","K6","RL1","K7","RL2","L1","P4","K5"] : ["U1","SH1","U11","HS1","Q1","U2","U3","U4","L1","J1"];
    const allKeys=Array.from(this.selectableMap.keys());
    this.sequence=[
      ...heroOrder.filter(k=>this.selectableMap.has(k)),
      ...allKeys.filter(k=>!heroOrder.includes(k))
    ];
    this.gripper=new Gripper(twGltf.scene);
    this.tweezersRoot=this.gripper.root;
    this.scene.add(this.tweezersRoot);
    this.highlight=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial({
      color:0x5caeff,opacity:.38,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending}));
    this.highlight.visible=false;
    this.scene.add(this.highlight);
    this.overview();
  }

  overview(){
    this.onInspect(this.routingBoard ? {
      ref:"BE-CC-01-A3",pkg:this.parts.length+" components",title:"Current and Voltage Routing Circuit",
      note:"An ATMEGA2560 drives four HK19F signal relays and five 10 A power relays.",
      check:"Check relay orientation and inspect the isolation slots for solder bridges.",
      why:"Milled slots separate the relay banks from the control circuitry."
    } : {
      ref:"PCB",pkg:this.parts.length+" components",title:"Board assembly",
      note:"Power conversion, timing and signal processing share a multilayer board.",
      check:"Optical inspection checks component placement. Radiography reveals hidden solder joints.",
      why:"Short supply paths limit noise around switching devices."
    });
  }
  get jawGapMm(){
    if(!this.liftState.entry)return null;
    const [a,b]=this.gripper.contacts();
    return b.sub(a).dot(this.liftState.entry.axis)*1000;
  }
  get activeGrip(){
    const {entry,phase}=this.liftState;
    return entry?{ref:entry.ref,phase,widthMm:entry.width*1000,axis:entry.axis.toArray(),jawGapMm:this.jawGapMm}:null;
  }
  _frame(){
    const wide=this.camera.aspect>1.5;
    const dir=new THREE.Vector3(.078,wide ? .79:.87,wide ? .625:.49).normalize();
    // Fit the four frustum planes to the assembled meshes, including near pins.
    // Recompute only on layout changes, never during the lift or the render loop.
    const u=vec().crossVectors(this.camera.up,dir).normalize();
    const v=vec().crossVectors(dir,u);
    const hy=Math.tan(34*Math.PI/360)*.938;
    const hx=hy*this.camera.aspect;
    const pt=vec();
    let left=Infinity,right=-Infinity,bottom=Infinity,top=-Infinity;
    this.pcbRoot.updateMatrixWorld(true);
    this.pcbRoot.traverse(mesh=>{
      if(!mesh.isMesh)return;
      const a=mesh.geometry.attributes.position;
      for(let i=0;i<a.count;i++){
        pt.fromBufferAttribute(a,i).applyMatrix4(mesh.matrixWorld);
        const x=pt.dot(u),y=pt.dot(v),z=pt.dot(dir);
        left=Math.min(left,x-z*hx);
        right=Math.max(right,x+z*hx);
        bottom=Math.min(bottom,y-z*hy);
        top=Math.max(top,y+z*hy);
      }
    });
    this.defaultTarget.copy(u).multiplyScalar((right+left)/2).addScaledVector(v,(top+bottom)/2);
    // Keep the overview distance fixed. Widen the lens on narrow screens so
    // even the foremost pins clear the viewport without relaxing zoom limits.
    const d=this.overviewDistance;
    let tanHalfFov=hy/.938;
    this.pcbRoot.traverse(mesh=>{
      if(!mesh.isMesh)return;
      const a=mesh.geometry.attributes.position;
      for(let i=0;i<a.count;i++){
        pt.fromBufferAttribute(a,i).applyMatrix4(mesh.matrixWorld).sub(this.defaultTarget);
        const extent=Math.max(Math.abs(pt.dot(u))/this.camera.aspect,Math.abs(pt.dot(v)));
        tanHalfFov=Math.max(tanHalfFov,extent/((d-pt.dot(dir))*.938));
      }
    });
    this.camera.fov=2*Math.atan(tanHalfFov)*180/Math.PI;
    this.camera.updateProjectionMatrix();
    this.zoomGoal=null;
    this.defaultCamPos.copy(this.defaultTarget).addScaledVector(dir,d);
    this.camera.position.copy(this.defaultCamPos);
    this.controls.target.copy(this.defaultTarget);
    this.controls.update();
  }
  zoomBy(factor){
    if(!this.overviewDistance)return;
    const d=this.zoomGoal??this.controls.getDistance();
    this.zoomGoal=THREE.MathUtils.clamp(d*factor,this.controls.minDistance,this.controls.maxDistance);
    this.moving=false;
    this.dirty=true;
  }
  _isCoverOpen(coverRef){
    return this.liftState.entry?.ref===coverRef || this.parkedCover?.ref===coverRef;
  }
  _parkCover(cover){
    if(this.parkedCover===cover)return;
    this._unparkCover();
    const liftY=Math.max(.046,(cover.item.liftHeightM||cover.item.liftHeightMm*.001||.03)+.016);
    const offset=new THREE.Vector3(0,liftY,-.026);
    cover.node.position.copy(cover.node.parent.worldToLocal(cover.homeWorld.clone().add(offset)));
    cover.node.updateWorldMatrix(true,true);
    cover.proxy.position.copy(cover.center).add(offset);
    cover.proxy.updateMatrixWorld(true);
    this.parkedCover=cover;
  }
  _unparkCover(){
    const cover=this.parkedCover;
    if(!cover)return;
    cover.node.position.copy(cover.homePos);
    cover.node.updateWorldMatrix(true,true);
    cover.proxy.position.copy(cover.center);
    cover.proxy.updateMatrixWorld(true);
    this.parkedCover=null;
  }
  pick(x,y){
    const rect=this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(2*(x-rect.left)/rect.width-1,1-2*(y-rect.top)/rect.height);
    this.raycaster.setFromCamera(this.pointer,this.camera);
    const ray=this.raycaster;
    const directHits=ray.intersectObjects(this.pickMeshes,false);
    for(const hit of directHits){
      const ref=hit.object.userData.refName;
      const coverRef=this.coverOf.get(ref);
      if(coverRef && !this._isCoverOpen(coverRef))continue;
      return ref;
    }
    // Overlapping padded targets use the nearest centre, not insertion order.
    const proxyHits=ray.intersectObjects(this.proxies,false).sort((a,b)=>
      ray.ray.distanceSqToPoint(a.object.position)-ray.ray.distanceSqToPoint(b.object.position)
    );
    for(const hit of proxyHits){
      const ref=hit.object.userData.refName;
      const coverRef=this.coverOf.get(ref);
      if(coverRef && !this._isCoverOpen(coverRef))continue;
      return ref;
    }
    return undefined;
  }
  hover(ref){
    const entry=this.selectableMap.get(ref);
    this.dirty=true;
    this.highlight.visible=!!entry;
    const panMode = this.navMode === "pan" || this._spacePan;
    this.renderer.domElement.style.cursor=panMode ? "move" : (entry?"pointer":"grab");
    if(!entry)return;
    this.highlight.position.copy(entry.proxy.position);
    this.highlight.rotation.copy(entry.proxy.rotation);
    this.highlight.scale.set(entry.width+.0005,entry.height+.0005,entry.depth+.0005);
  }
  pickWorldPoint(clientX, clientY){
    if(!this.pcbRoot)return null;
    const r=this.renderer.domElement.getBoundingClientRect();
    if(!r.width||!r.height)return null;
    this.pointer.set(((clientX-r.left)/r.width)*2-1,-((clientY-r.top)/r.height)*2+1);
    this.raycaster.setFromCamera(this.pointer,this.camera);
    const hits=this.raycaster.intersectObject(this.pcbRoot,true);
    return hits.length?hits[0].point.clone():null;
  }
  _clampPanTarget(){
    if(!this.controls||!this.span)return;
    const limX=Math.max(this.boardHalfX||this.span*.5,this.span*.45)*1.05;
    const limZ=Math.max(this.boardHalfZ||this.span*.5,this.span*.45)*1.05;
    const t=this.controls.target;
    const nx=THREE.MathUtils.clamp(t.x,-limX,limX);
    const ny=THREE.MathUtils.clamp(t.y,-0.005,0.085);
    const nz=THREE.MathUtils.clamp(t.z,-limZ,limZ);
    const dx=nx-t.x, dy=ny-t.y, dz=nz-t.z;
    if(Math.abs(dx)>1e-7||Math.abs(dy)>1e-7||Math.abs(dz)>1e-7){
      t.set(nx,ny,nz);
      this.camera.position.x+=dx;
      this.camera.position.y+=dy;
      this.camera.position.z+=dz;
    }
  }
  _bindEvents(){
    const dom=this.renderer.domElement;
    dom.addEventListener("pointerdown",e=>{
      this.pointerDownPos.set(e.clientX,e.clientY);
      this._downButton=e.button;
      if(e.buttons)dom.style.cursor=(this.navMode==="pan"||this._spacePan||e.button===2||e.button===1)?"grabbing":"grabbing";
    });
    dom.addEventListener("pointermove",e=>{
      if(!e.buttons){
        if(this.navMode==="pan"||this._spacePan){this.hover();return;}
        this.hover(this.pick(e.clientX,e.clientY));
      }
    });
    dom.addEventListener("pointerleave",()=>this.hover());
    dom.addEventListener("pointerup",e=>{
      const panMode=this.navMode==="pan"||this._spacePan;
      if(panMode){dom.style.cursor="move";return;}
      if(e.button!==0 || this._downButton!==0)return;
      if(Math.hypot(e.clientX-this.pointerDownPos.x,e.clientY-this.pointerDownPos.y)>6)return;
      const ref=this.pick(e.clientX,e.clientY);
      if(this.liftState.entry && (!ref || this.liftState.entry.ref===ref))this.drop();
      else if(ref)this.liftComponent(ref);
    });
    this.onKey=e=>{if(e.key==="Escape" && this.visible)this.drop()};
    document.addEventListener("keydown",this.onKey);
    this._onResize=()=>{
      const w=this.host.clientWidth,h=this.host.clientHeight;
      if(!w||!h)return;
      this.camera.aspect=w/h;
      this.camera.updateProjectionMatrix();
      this.dirty=true;
      this.renderer.setSize(w,h,false);
      if(!this.liftState.entry)this._frame();
    };
    new ResizeObserver(this._onResize).observe(this.host);
  }
  liftNextSample(){
    if(!this.sequence)return;
    this.liftComponent(this.sequence[this.liftSeqIdx%this.sequence.length]);
  }
  _returnPart(keepParkedCover=false){
    const entry=this.liftState.entry;
    if(entry){
      entry.node.position.copy(entry.homePos);
      entry.node.updateWorldMatrix(true,true);
      entry.proxy.position.copy(entry.center);
      entry.proxy.updateMatrixWorld();
      this.tweezersRoot.visible=false;
      this.liftState.entry=null;
      this.liftState.phase="idle";
    }
    if(!keepParkedCover)this._unparkCover();
  }
  liftComponent(ref){
    const entry=this.selectableMap.get(ref);
    if(!entry)return;
    this.hover();
    this.zoomGoal=null;
    const neededCoverRef=this.coverOf.get(ref);
    const neededCover=neededCoverRef?this.selectableMap.get(neededCoverRef):null;
    const keepCover=Boolean(neededCover && this.parkedCover===neededCover);
    this._returnPart(keepCover);
    if(neededCover)this._parkCover(neededCover);
    this.liftSeqIdx=this.sequence.indexOf(ref)+1;
    const code=classCodeFor(entry.item);
    const tpl=code?this.manifest?.classTemplates?.[code]:null;
    const liftHeight=entry.item.liftHeightM||(entry.item.liftHeightMm||tpl?.liftHeightMm||16)*.001;
    const startMs=performance.now();
    this.dirty=true;
    this.liftState={entry,phase:"approach",startMs,liftHeight};
    this.onInspect(inspect(entry.item,this.manifest?.classTemplates));
    this.focusTarget=entry.center.clone();
    this.focusTarget.y+=liftHeight*.55;
    const distance=THREE.MathUtils.clamp(
      Math.max((entry.depth+.014)*2.1/Math.min(1,this.camera.aspect),2.65*(liftHeight+entry.height)),
      this.controls.minDistance,this.controls.maxDistance);
    this.focusPos=this.focusTarget.clone().addScaledVector(new THREE.Vector3(.48,.49,.8).normalize(),distance);
    this.lastCam=startMs;
    this.moving=true;
    this._updateTweezers(startMs);
  }

  drop(){
    const st=this.liftState;
    if(!st.entry || st.dropAt!=null)return;
    this.hover();
    st.dropAt=performance.now();
    st.reverseFrom= Math.min(1460,Math.max(0,st.dropAt-st.startMs));
    st.phase="lower";
    this.zoomGoal=null;
    this.dirty=true;
  }
  resetView(){
    if(!this.parts)return;
    this.moving=false;
    this.targetGoal=null;
    this.zoomGoal=null;
    this._returnPart();
    this.hover();
    this.liftSeqIdx=0;
    this._frame();
    this.overview();
  }
  setActiveNodes(nodeList){
    this.activeNodes=new Set(nodeList);
    this.dirty=true;
  }
  _updateTweezers(now){
    const st=this.liftState,part=st.entry;
    if(!part)return;
    const down=st.dropAt!=null;
    const t=down ? (this.reducedMotion?0:st.reverseFrom-(now-st.dropAt)*1.45)
                 : (this.reducedMotion?1600:Math.max(0,now-st.startMs));
    if(down && t<=0){
      this._returnPart();
      this.overview();
      this.focusTarget=this.defaultTarget.clone();
      this.focusPos=this.defaultCamPos.clone();
      this.lastCam=now;
      this.moving=true;
      return;
    }
    st.phase=down?(t>830?"lower":t>520?"release":"withdraw"):
      (t<520?"approach":t<830?"grip":t<1460?"lift":"hold");
    const above=(1-ease(t/520))*(.028+part.height);
    const clearance=.002*(1-ease((t-520)/310));
    const dy=st.liftHeight*ease((t-830)/630);
    this.gripper.pose(part,clearance,above+dy);
    part.node.position.copy(part.node.parent.worldToLocal(part.homeWorld.clone().add(new THREE.Vector3(0,dy,0))));
    part.node.updateWorldMatrix(true,true);
    part.proxy.position.copy(part.center);
    part.proxy.position.y+=dy;
    part.proxy.updateMatrixWorld(true);
  }

  _updateEmissives(sec) {
    let idx = 0;
    for (const [name, meshes] of this.emissiveMap.entries()) {
      const on = this.activeNodes.has(name);
      const pulse = 0.70 + 0.30 * Math.sin(sec * 5.2 + idx * 0.65);
      idx++;
      for (const m of meshes) {
        if (m.material && "emissiveIntensity" in m.material) {
          m.material.emissiveIntensity = on ? 1.85 * pulse : 0.22;
        }
      }
    }
  }

  dispose() {
    this.disposed = true;
    document.removeEventListener("keydown",this.onKey);
    cancelAnimationFrame(this.rafId);
    if (this.io) this.io.disconnect();
    document.removeEventListener("visibilitychange",this.syncVisibility);
    window.removeEventListener("resize", this._onResize);
    if (this.renderer) this.renderer.dispose();
  }
}
