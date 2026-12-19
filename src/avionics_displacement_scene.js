// The native video is the idle surface. Only draw a transparent patch of
// refracted pixels while a pointer wake is alive.
const vertex = `#version 300 es
out vec2 uv;
void main(){
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  uv=p;
  gl_Position=vec4(p*2.-1.,0.,1.);
}`;
const fragment = `#version 300 es
precision highp float;
uniform sampler2D frame;
uniform vec2 size, crop;
uniform vec4 trail[12]; // CSS x,y (bottom left), age, speed
uniform int count;
in vec2 uv;
out vec4 outColor;
void main(){
  vec2 bend=vec2(0.);
  float strength=0.;
  float radius=clamp(min(size.x,size.y)*.19,72.,185.);
  for(int i=0;i<12;i++){
    if(i>=count) break;
    vec4 point=trail[i];
    vec2 v=(uv*size-point.xy)/radius;
    float r=length(v);
    if(r>1.3) continue;
    float envelope=pow(1.-point.z,2.)*(1.-smoothstep(.15,1.3,r))*point.w;
    float wave=sin(7.*r-5.8*point.z);
    bend+=v*(.65+.55*wave)*envelope;
    strength+=envelope;
  }
  if(strength<.001) discard;
  vec2 shift=bend/(1.+.55*strength)*radius*.56;
  vec2 pixel=crop/size;
  vec2 base=(uv-.5)*crop+.5;
  vec2 p=base+shift*pixel;
  vec2 axis=shift*pixel*.072;
  vec3 lens=texture(frame,p).rgb*.50+
            (texture(frame,p+axis).rgb+texture(frame,p-axis).rgb)*.25;
  lens.r=mix(lens.r,texture(frame,p+axis*1.35).r,.64);
  lens.b=mix(lens.b,texture(frame,p-axis*1.35).b,.64);
  outColor=vec4(lens,smoothstep(.002,.22,strength));
}`;

export class AvionicsDisplacementScene {
  constructor(opts){Object.assign(this,opts)}
  init(){
    const {canvas,section,video}=this;
    const gl=canvas.getContext("webgl2",{alpha:true,premultipliedAlpha:false,antialias:false,depth:false});
    if(!gl) return {backendType:"video"};
    const program=gl.createProgram();
    for(const [kind,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
      const shader=gl.createShader(kind);
      gl.shaderSource(shader,source);
      gl.compileShader(shader);
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program,shader);
    }
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const loc=name=>gl.getUniformLocation(program,name);
    const count=loc("count"), trail=loc("trail[0]"), crop=loc("crop"), size=loc("size");
    gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
    for(const key of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D,key,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);
    const status={backendType:"webgl2",points:0,peak:0,frames:0};
    const values=new Float32Array(48);
    const pts=[];
    let raf=0,w,h,visible=false;
    Object.defineProperty(status,"rafId",{get:()=>raf,enumerable:true});
    const sync=()=>{
      const r=section.getBoundingClientRect();
      visible=r.bottom>0 && r.top<innerHeight && !document.hidden;
      if(!visible){
        cancelAnimationFrame(raf);
        raf=0;pts.length=0;status.points=0;
        canvas.style.visibility="hidden";
      }
    };
    new IntersectionObserver(sync).observe(section);
    document.addEventListener("visibilitychange",sync);
    const resize=()=>{
      w=canvas.clientWidth;h=canvas.clientHeight;
      status.dpr=Math.min(devicePixelRatio,1.5);
      canvas.width=Math.round(w*status.dpr);canvas.height=Math.round(h*status.dpr);
      gl.viewport(0,0,canvas.width,canvas.height);
      gl.uniform2f(size,w,h);
    };
    new ResizeObserver(resize).observe(canvas);
    resize();
    const draw=()=>{
      raf=0;
      const t=performance.now();
      while(pts.length && t-pts[0].t>=740) pts.shift();
      status.points=pts.length;
      status.peak=Math.max(status.peak,pts.length);
      if(!pts.length || video.readyState<2 || !w || !h){
        canvas.style.visibility="hidden";
        return;
      }
      pts.forEach(({x,y,t:time,speed},i)=>values.set([x,y,(t-time)/740,speed],4*i));
      const ratio=w*video.videoHeight/(h*video.videoWidth);
      gl.uniform2f(crop,Math.min(1,ratio),Math.min(1,1/ratio));
      gl.uniform4fv(trail,values);
      gl.uniform1i(count,pts.length);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,video);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES,0,3);
      canvas.style.visibility="visible";
      status.frames++;
      raf=requestAnimationFrame(draw);
    };
    if(!matchMedia("(prefers-reduced-motion: reduce)").matches){
      section.addEventListener("pointermove",e=>{
        if(!visible)return;
        const r=canvas.getBoundingClientRect();
        const x=e.clientX-r.left,y=r.bottom-e.clientY,t=performance.now(),p=pts.at(-1);
        const d=p?Math.hypot(x-p.x,y-p.y):12;
        if(d<2)return;
        if(pts.length===12)pts.shift();
        pts.push({x,y,t,speed:p?Math.min(1,.35+d/Math.max(8,t-p.t)):.6});
        if(!raf)raf=requestAnimationFrame(draw);
      },{passive:true});
    }
    return status;
  }
}
