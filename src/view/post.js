// Low internal resolution made to look deliberate: camera motion blur, glow, film grade, light sharpen, grain.
import * as THREE from 'three';
const V = 'varying vec2 u; void main(){ u=uv; gl_Position=vec4(position.xy,0.,1.); }';
export class Post {
  constructor(r) { this.r = r; const q = new THREE.PlaneGeometry(2, 2), mk = (f, U) => new THREE.ShaderMaterial({ vertexShader: V, fragmentShader: f, uniforms: U, depthTest: false, depthWrite: false });
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }); this.rt.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType); this.b1 = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }); this.b2 = this.b1.clone(); const t = v => ({ value: v });
    this.bright = mk('varying vec2 u; uniform sampler2D T; uniform vec2 px; void main(){ vec3 c=vec3(0.); for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){ vec3 s=min(texture2D(T,u+vec2(i,j)*px*2.).rgb,vec3(8.)); c+=s*smoothstep(.75,1.9,dot(s,vec3(.3,.6,.1))); } gl_FragColor=vec4(c/9.,1.); }', { T: t(null), px: t(new THREE.Vector2()) });
    this.blur = mk('varying vec2 u; uniform sampler2D T; uniform vec2 d; void main(){ vec3 c=vec3(0.); float w=0.; for(int i=-6;i<=6;i++){ float g=exp(-float(i*i)/14.); c+=texture2D(T,u+d*float(i)).rgb*g; w+=g; } gl_FragColor=vec4(c/w,1.); }', { T: t(null), d: t(new THREE.Vector2()) });
    this.fin = mk(`varying vec2 u; uniform sampler2D T, D, Bl; uniform mat4 inv, prev; uniform vec4 foc; uniform vec2 px; uniform float str, time, hurt, punch, sat, fade;
      vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); } float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
      void main(){ float d=texture2D(D,u).r; vec4 w=inv*vec4(u*2.-1.,d*2.-1.,1.); w/=w.w; vec4 p=prev*w; vec2 v=(u-(p.xy/p.w*.5+.5))*str; 
        float keep=smoothstep(foc.w*.8, foc.w*1.3, distance(w.xyz, foc.xyz)); v*=keep; float l=length(v); v*=min(1., .045/max(l,1e-5)); vec2 c0=u-.5; v+=c0*punch*.035*smoothstep(.1,.6,length(c0));
        vec3 c=vec3(0.); float j=h(u*771.+time)-.5; float W=0.; for(int i=0;i<9;i++){ vec2 q=u+v*((float(i)+j)/8.-.5); float dd=i==4?1.:step(d-.02, texture2D(D,q).r)+.15; c+=min(texture2D(T,q).rgb,vec3(12.))*dd; W+=dd; } c/=W;
        vec3 n=(texture2D(T,u+vec2(px.x,0)).rgb+texture2D(T,u-vec2(px.x,0)).rgb+texture2D(T,u+vec2(0,px.y)).rgb+texture2D(T,u-vec2(0,px.y)).rgb)*.25; vec3 cc=texture2D(T,u).rgb; c=max(c+clamp(cc-n,-.25,.25)*.45*(1.-smoothstep(.0,.008,length(v))),0.);
        c+=texture2D(Bl,u).rgb*.34; c=aces(c*.92); float y=dot(c,vec3(.2126,.7152,.0722)); c=mix(vec3(y),c,sat); c=mix(c, c*vec3(1.05,1.01,.92), smoothstep(.3,.9,y)); c=mix(c, c*vec3(.93,1.,1.04), smoothstep(.35,.0,y)); 
        float vg=dot(c0,c0)*1.5; c*=1.-vg*.55; c=mix(c, vec3(.45,.02,.0)*(.3+y), clamp(hurt*vg*1.9,0.,.8)); c=pow(c,vec3(1./2.2)); c+=(h(u*913.7+fract(time))-.5)*.035; gl_FragColor=vec4(c*fade,1.); }`,
      { T: t(this.rt.texture), D: t(this.rt.depthTexture), Bl: t(this.b1.texture), inv: t(new THREE.Matrix4()), prev: t(new THREE.Matrix4()), foc: t(new THREE.Vector4()), px: t(new THREE.Vector2()), str: t(1), time: t(0), hurt: t(0), punch: t(0), sat: t(1.1), fade: t(1) });
    this.s = new THREE.Scene(); this.c = new THREE.Camera(); this.m = new THREE.Mesh(q, this.fin); this.m.frustumCulled = false; this.s.add(this.m); this.vp = new THREE.Matrix4(); this.last = new THREE.Matrix4(); this.first = true; }
  size(w, h) { this.rt.setSize(w, h); const a = Math.max(8, w>>2), b = Math.max(8, h>>2); this.b1.setSize(a, b); this.b2.setSize(a, b); this.fin.uniforms.px.value.set(1/w, 1/h); this.bright.uniforms.px.value.set(1/w, 1/h); }
  pass(m, t) { this.m.material = m; this.r.setRenderTarget(t); this.r.render(this.s, this.c); }
  render(scene, cam, dt, foc) { const r = this.r, U = this.fin.uniforms; r.setRenderTarget(this.rt); r.render(scene, cam); this.vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); if (this.first) { this.last.copy(this.vp); this.first = false; }
    this.bright.uniforms.T.value = this.rt.texture; this.pass(this.bright, this.b1); const B = this.blur.uniforms; B.T.value = this.b1.texture; B.d.value.set(1.3/this.b1.width, 0); this.pass(this.blur, this.b2); B.T.value = this.b2.texture; B.d.value.set(0, 1.3/this.b1.height); this.pass(this.blur, this.b1);
    U.inv.value.copy(this.vp).invert(); U.prev.value.copy(this.last); U.foc.value.copy(foc); U.str.value = Math.min(1.6, .012 / Math.max(dt, .004)); this.pass(this.fin, null); this.last.copy(this.vp); }
}
