// The traces and packets are illustrative, generated locally without device I/O.
const code=[
  "static void sample_tick(void) {",
  "    const uint32_t t = TIM2->CNT;",
  "    if (!(ADC1->ISR & ADC_ISR_EOC))",
  "        return;",
  "    uint16_t raw = ADC1->DR;",
  "    buffer[head++] = raw;",
  "    head &= BUFFER_MASK;",
  "    update_pwm(raw, t);",
  "}",
  "",
  "void DMA1_Channel1_IRQHandler(void) {",
  "    if (DMA1->ISR & DMA_ISR_TCIF1) {",
  "        DMA1->IFCR = DMA_IFCR_CTCIF1;",
  "        frame_ready = true;",
  "    }",
  "}",
  "",
  "static inline void set_duty(uint16_t v) {",
  "    TIM1->CCR1 = v < period ? v : period;",
  "}",
  "",
  "while (ring_read(&rx, &frame)) {",
  "    if (frame.id == SENSOR_ID)",
  "        decode_sample(frame.data);",
  "}"
];
const hex=(n,d=2)=>n.toString(16).toUpperCase().padStart(d,"0");
const palette=["#10B981","#3B82F6","#E2E8F0"];
function row(i,type){
  const payload=Array.from({length:8},(_,j)=>hex((i*37+j*17+i*j)&255)).join(" ");
  if(type===0)return "0x"+hex(0x20000000+i*8,8)+"    "+payload;
  if(type===1)return code[i%code.length];
  if(i%11===0)return " ";
  if(i%11===1)return "CAN-FD   /   RX    0x"+hex(0x120+i,3);
  if(i%11===6)return "DMA   /   PWM    "+((i*1137)&65535).toString(2).padStart(16,"0");
  if(i%11===7)return "ARM    R"+i%13+"    0x"+hex(0x20000800+i*4,8);
  return payload;
}
export class FirmwareCodeFilm {
  constructor(canvas){
    this.canvas=canvas;
    this.ctx=canvas.getContext("2d",{alpha:false});
    this.rafId=0;
    this.frames=0;
    this.layers=[];
    this.reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.syncVisibility=this.syncVisibility.bind(this);
    this.draw=this.draw.bind(this);
    new IntersectionObserver(this.syncVisibility).observe(canvas);
    new ResizeObserver(()=>{this.layers=[];this.syncVisibility()}).observe(canvas);
    document.addEventListener("visibilitychange",this.syncVisibility);
    document.fonts.ready.then(()=>{this.layers=[];this.syncVisibility()});
  }
  syncVisibility(){
    const r=this.canvas.getBoundingClientRect();
    this.visible=!document.hidden && r.bottom>0 && r.top<innerHeight && r.width>0;
    if(!this.visible){cancelAnimationFrame(this.rafId);this.rafId=0}
    else if(!this.rafId)this.rafId=requestAnimationFrame(this.draw);
  }
  prepare(){
    const c=this.canvas;
    const d=this.dpr=Math.min(devicePixelRatio,1.5);
    this.w=c.width=Math.round(c.clientWidth*d);
    this.h=c.height=Math.round(c.clientHeight*d);
    // Rasterize the glyphs once per size. Each layer scrolls at its own rate.
    const unit=Math.max(0.82,Math.min(1.3,c.clientWidth/1440));
    this.layers=[ [11,72,.25],[15,148,.85],[13,224,.78] ].map(([size,speed,opacity],type)=>{
      const px=Math.round(size*d*unit);
      const line=Math.round(px*1.58);
      const tile=new OffscreenCanvas(Math.round(px*[23,28,21][type]),line*[56,code.length*2,55][type]);
      const g=tile.getContext("2d");
      g.font='500 '+px+'px "JetBrains Mono", monospace';
      for(let i=0;i<tile.height/line;i++){
        g.fillStyle=palette[type===1 ? (i%5===0?0:i%3===0?1:2) : (i%11===1?2:i%3===0?1:0)];
        g.fillText(row(i,type),0,i*line+px);
      }
      return {tile,speed:speed*d,opacity};
    });
  }
  draw(ms){
    this.rafId=0;
    if(!this.visible)return;
    if(!this.layers.length)this.prepare();
    const t=ms*.001,g=this.ctx,w=this.w,h=this.h,d=this.dpr;
    g.globalAlpha=1;
    g.fillStyle="#070C12";
    g.fillRect(0,0,w,h);
    this.layers.forEach(({tile,speed,opacity},k)=>{
      g.globalAlpha=opacity;
      const start=k===0?0:k===1?w*.49:w*.80;
      const end=k===0?w:start+1;
      for(let x=start;x<end;x+=tile.width+18*d){
        const y0=-Math.round((t*speed+x*.36)%tile.height);
        for(let y=y0;y<h;y+=tile.height)g.drawImage(tile,Math.round(x),y);
      }
    });
    g.lineWidth=d*1.3;
    for(let k=0;k<2;k++){
      g.strokeStyle=palette[k];
      g.globalAlpha=.66;
      g.beginPath();
      for(let x=0;x<w;x+=3*d){
        const phase=x/d*.032+4*t;
        const carrier=Math.sin(phase)*.72+Math.sin(phase*3.1)*.27;
        const gain=Math.pow(.5+.5*Math.sin(phase*.21),4);
        const value=k===0?carrier*(.18+gain):Math.tanh(Math.sin(phase*1.65)*16)*.32;
        g.lineTo(x,h*(.76+k*.1)+value*40*d);
      }
      g.stroke();
    }
    this.frames++;
    if(!this.reduced)this.rafId=requestAnimationFrame(this.draw);
  }
}
