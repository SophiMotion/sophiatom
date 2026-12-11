// Small perspective renderer: no WebGL library, CDN, textures or external assets.
const TAU = Math.PI * 2;
const rgb = hex => hex.match(/[a-f\d]{2}/gi).map(v => parseInt(v, 16));
const shade = (hex, k) => `rgb(${rgb(hex).map(v => Math.min(255, Math.round(v*k))).join(',')})`;
export class CarModel {
  constructor(canvas) {
    this.canvas=canvas; this.gl=canvas.getContext('webgl',{antialias:true,alpha:true});
    this.ctx=this.gl?null:canvas.getContext('2d'); this.color='#326ed0';
    if(this.gl)this.initGL();
    this.left=0; this.right=0; this.spin=[0,0]; this.orbit=0; this.yaw=0;
    this.last=0; this.phase=0; this.pitch=.66; this.polygons=[];
    this.reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
    new ResizeObserver(()=>this.resize()).observe(canvas);
    let drag=null;
    canvas.addEventListener('pointerdown',e=>{ drag={x:e.clientX,orbit:this.orbit};canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove',e=>{if(drag)this.orbit=drag.orbit+(e.clientX-drag.x)*.012;});
    for(const evt of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(evt,()=>drag=null);
    this.resize(); requestAnimationFrame(t=>this.frame(t));
  }
  resize(){const r=this.canvas.getBoundingClientRect(),d=Math.min(devicePixelRatio||1,2);this.w=r.width;this.h=r.height;this.canvas.width=Math.round(r.width*d);this.canvas.height=Math.round(r.height*d);if(this.gl)this.gl.viewport(0,0,this.canvas.width,this.canvas.height);else this.ctx.setTransform(d,0,0,d,0,0);}
  initGL(){
    const g=this.gl;
    const shader=(type,source)=>{const s=g.createShader(type);g.shaderSource(s,source);g.compileShader(s);if(!g.getShaderParameter(s,g.COMPILE_STATUS))throw Error(g.getShaderInfoLog(s));return s;};
    const p=g.createProgram();
    g.attachShader(p,shader(g.VERTEX_SHADER,`attribute vec3 pos;attribute vec3 color;uniform vec2 scale;varying vec3 tint;void main(){float d=7.5+pos.z;gl_Position=vec4(pos.x*scale.x,pos.y*scale.y+0.20*d,1.004008*d-0.200401,d);tint=color;}`));
    g.attachShader(p,shader(g.FRAGMENT_SHADER,`precision mediump float;varying vec3 tint;void main(){gl_FragColor=vec4(tint,1.0);}`));
    g.linkProgram(p);if(!g.getProgramParameter(p,g.LINK_STATUS))throw Error(g.getProgramInfoLog(p));g.useProgram(p);
    this.buffer=g.createBuffer();g.bindBuffer(g.ARRAY_BUFFER,this.buffer);
    for(const [name,offset]of [['pos',0],['color',12]]){const a=g.getAttribLocation(p,name);g.enableVertexAttribArray(a);g.vertexAttribPointer(a,3,g.FLOAT,false,24,offset);}
    this.scaleUniform=g.getUniformLocation(p,'scale');g.enable(g.DEPTH_TEST);g.depthFunc(g.LEQUAL);g.clearColor(0,0,0,0);
    this.canvas.addEventListener('webglcontextlost',e=>e.preventDefault());
    this.canvas.addEventListener('webglcontextrestored',()=>{this.initGL();this.resize();});
  }
  renderGL(){
    const g=this.gl,verts=[];
    const vertex=(p,c)=>verts.push(...p,...c);
    const color=c=>(c.startsWith('#')?rgb(c):c.match(/[\d.]+/g).map(Number)).map(v=>v/255);
    for(const f of this.polygons){const c=color(f.color);for(let i=1;i<f.p.length-1;i++){vertex(f.p[0],c);vertex(f.p[i],c);vertex(f.p[i+1],c);}}
    // A flat contact shadow; floor lines remain quieter than the model.
    for(let i=0;i<36;i++)for(const p of [[0,.002,0],[1.25*Math.cos(i*TAU/36),.002,1.55*Math.sin(i*TAU/36)],[1.25*Math.cos((i+1)*TAU/36),.002,1.55*Math.sin((i+1)*TAU/36)]])vertex(this.transform(p,false),[.105,.108,.105]);
    const triangles=verts.length/6,offset=this.phase%.65;
    for(let n=-12;n<=12;n++)for(const line of [[[n*.65,0,-7],[n*.65,0,7]],[[-7,0,n*.65+offset],[7,0,n*.65+offset]]])for(const p of line)vertex(this.transform(p,false),[.175,.183,.175]);
    g.clear(g.COLOR_BUFFER_BIT|g.DEPTH_BUFFER_BIT);
    const s=Math.min(this.w*.145,(this.h-65)*.27);g.uniform2f(this.scaleUniform,15*s/this.w,15*s/this.h);
    g.bufferData(g.ARRAY_BUFFER,new Float32Array(verts),g.DYNAMIC_DRAW);
    g.drawArrays(g.TRIANGLES,0,triangles);g.drawArrays(g.LINES,triangles,verts.length/6-triangles);
  }
  setColor(color){this.color=color;}
  setWheels(l,r){this.left=l/100;this.right=r/100;}
  reset(){this.orbit=0;}
  transform(p,local=true){
    let [x,y,z]=p;
    if(local){const a=this.yaw,c=Math.cos(a),s=Math.sin(a);[x,z]=[x*c-z*s,x*s+z*c];}
    const a=-.55+this.orbit,c=Math.cos(a),s=Math.sin(a);
    [x,z]=[x*c-z*s,x*s+z*c];
    const cp=Math.cos(this.pitch),sp=Math.sin(this.pitch);
    y-=1.05;
    return [x,y*cp+z*sp,-y*sp+z*cp];
  }
  project(p){const k=7.5/(7.5+p[2]);const scale=Math.min(this.w*.145,(this.h-65)*.27);return[this.w*.5+p[0]*scale*k,this.h*.4-p[1]*scale*k];}
  polygon(points,color,local=true){const p=points.map(v=>this.transform(v,local));this.polygons.push({p,color,z:p.reduce((a,v)=>a+v[2],0)/p.length});}
  box(x,y,z,w,h,d,color){
    const a=x-w/2,b=x+w/2,c=y-h/2,e=y+h/2,f=z-d/2,g=z+d/2;
    // Tile broad top faces so their average depth cannot paint over far studs.
    const nx=Math.ceil(w/.22),nz=Math.ceil(d/.22),top=shade(color,1.12);
    for(let i=0;i<nx;i++)for(let j=0;j<nz;j++){
      const x0=a+w*i/nx,x1=a+w*(i+1)/nx,z0=f+d*j/nz,z1=f+d*(j+1)/nz;
      this.polygon([[x0,e,z0],[x1,e,z0],[x1,e,z1],[x0,e,z1]],top);
    }
    this.polygon([[a,c,f],[b,c,f],[b,e,f],[a,e,f]],shade(color,.9));
    this.polygon([[a,c,g],[b,c,g],[b,e,g],[a,e,g]],shade(color,.72));
    this.polygon([[a,c,f],[a,e,f],[a,e,g],[a,c,g]],shade(color,.73));
    this.polygon([[b,c,f],[b,e,f],[b,e,g],[b,c,g]],shade(color,1));
  }
  cylinder(x,y,z,r,length,color,axis='y',phase=0,segments=16){
    const pt=(angle,side)=>axis==='y'?[x+r*Math.cos(angle),y+side*length/2,z+r*Math.sin(angle)]:[x+side*length/2,y+r*Math.cos(angle),z+r*Math.sin(angle)];
    const ends=[[],[]];
    for(let i=0;i<segments;i++){
      const a=i*TAU/segments+phase,b=(i+1)*TAU/segments+phase;
      const A=pt(a,-1),B=pt(b,-1),C=pt(b,1),D=pt(a,1);
      this.polygon([A,B,C,D],shade(color,.68+.28*(Math.cos(a-.7)+1)/2));ends[0].push(A);ends[1].push(D);
    }
    this.polygon(ends[0],shade(color,.8));this.polygon(ends[1],shade(color,1.1));
  }
  wheel(x,z,phase){
    this.cylinder(x,.51,z,.5,.28,'#363936','x',phase,24);
    // Tire blocks and spokes rotate with each independent wheel.
    for(let i=0;i<24;i++){
      let a=i*TAU/24+phase,b=a+.065;
      this.polygon([[x-.15,.51+.507*Math.cos(a),z+.507*Math.sin(a)],[x+.15,.51+.507*Math.cos(a),z+.507*Math.sin(a)],[x+.15,.51+.507*Math.cos(b),z+.507*Math.sin(b)],[x-.15,.51+.507*Math.cos(b),z+.507*Math.sin(b)]],'#474a46');
    }
    const face=x+(x>0?.151:-.151);
    this.cylinder(face,.51,z,.377,.018,'#deded8','x',phase,24);
    for(let i=0;i<6;i++){
      const a=i*TAU/6+phase,b=a+.35;
      this.polygon([[face+(x>0?.014:-.014),.51+.13*Math.cos(a),z+.13*Math.sin(a)],[face+(x>0?.014:-.014),.51+.32*Math.cos(a+.1),z+.32*Math.sin(a+.1)],[face+(x>0?.014:-.014),.51+.32*Math.cos(b),z+.32*Math.sin(b)]],'#8c9694');
    }
    this.cylinder(face+(x>0?.025:-.025),.51,z,.105,.03,'#b7bcb9','x',phase,14);
  }
  drawCar(){
    this.box(0,.4,.08,1.62,.14,2.6,'#cbc9bc');
    this.box(0,.78,.08,1.7,.62,2.6,this.color);
    this.box(0,1.13,.08,1.76,.14,2.66,'#35a88b');
    for(let x=-.66;x<=.67;x+=.33)for(let z=-1;z<=1.1;z+=.33)this.cylinder(x,1.235,z,.106,.09,'#3eb597','y',0,10);
    // Two axles, four road wheels. Both wheels on a side follow that servo.
    for(const z of [-.92,1.08]){
      this.cylinder(0,.51,z,.065,2.26,'#747c7c','x',0,12);
      this.wheel(-1.13,z,this.spin[0]);this.wheel(1.13,z,this.spin[1]);
    }
    this.box(0,1.36,-.97,.65,.26,.54,'#f17e68');
    this.box(-.3,1.49,-1.08,1.2,.16,.3,'#f17e68');
    for(let x=-.72;x<=.21;x+=.31)this.cylinder(x,1.61,-1.08,.105,.08,'#f58c76','y',0,12);
    this.box(.1,1.81,.92,.95,1.39,.13,'#b3b8b8');
    this.box(.1,1.88,.837,.76,1.12,.025,'#42494a');
    this.box(.1,2.11,.81,.58,.54,.05,'#aeb1a9');
    this.box(.1,1.43,.8,.25,.2,.08,'#d7d9d3');
    this.box(.1,1.43,.75,.12,.09,.025,'#6d7373');
    for(let y=1.37;y<=2.3;y+=.15){this.cylinder(-.34,y,.81,.029,.025,'#c9c4a6','x',0,8);this.cylinder(.54,y,.81,.029,.025,'#c9c4a6','x',0,8);}
    this.box(-.53,1.4,.96,.15,.45,.2,'#8f9698');this.box(.73,1.4,.96,.15,.45,.2,'#8f9698');
  }
  frame(t){
    const dt=Math.min((t-this.last)/1000||0,.05);this.last=t;
    if(!this.reduced){this.spin[0]-=this.left*dt*8;this.spin[1]-=this.right*dt*8;this.phase+=(this.left+this.right)*dt*.6;}
    if(!this.reduced)this.yaw=(this.yaw+(this.left-this.right)*dt*.95)%TAU;
    if(this.gl){this.polygons=[];this.drawCar();this.renderGL();requestAnimationFrame(v=>this.frame(v));return;}
    const ctx=this.ctx;ctx.clearRect(0,0,this.w,this.h);
    ctx.strokeStyle='#ffffff0c';ctx.lineWidth=.7;
    const offset=this.phase%0.65;
    for(let n=-10;n<=10;n++){
      for(const line of [[[n*.65,0,-6],[n*.65,0,6]],[[-6,0,n*.65+offset],[6,0,n*.65+offset]]]){
        const a=this.project(this.transform(line[0],false)),b=this.project(this.transform(line[1],false));ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(...b);ctx.stroke();
      }
    }
    // Ground contact shadow follows the same camera projection.
    ctx.save();ctx.translate(this.w/2,this.h*.52);ctx.scale(1,.32);let g=ctx.createRadialGradient(0,0,10,0,0,this.w*.26);g.addColorStop(0,'#0008');g.addColorStop(1,'#0000');ctx.fillStyle=g;ctx.fillRect(-this.w/2,-this.h,this.w,this.h*2);ctx.restore();
    this.polygons=[];this.drawCar();this.polygons.sort((a,b)=>b.z-a.z);
    for(const f of this.polygons){ctx.beginPath();f.p.forEach((p,i)=>{const q=this.project(p);i?ctx.lineTo(...q):ctx.moveTo(...q);});ctx.closePath();ctx.fillStyle=f.color;ctx.fill();}
    requestAnimationFrame(v=>this.frame(v));
  }
}
