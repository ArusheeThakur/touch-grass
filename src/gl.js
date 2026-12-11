// WebGL2 plumbing: textures, the moss-coverage pass, the keyboard/moss pass and
// per-cluster plant meshes deformed around their own roots.
import { MOSS } from './growth.js';

const MAXK = 96;

export async function loadImage(url) {
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  await img.decode();
  return img;
}

export async function readImageData(url) {
  const img = await loadImage(url);
  const c = document.createElement('canvas');
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0);
  return x.getImageData(0, 0, c.width, c.height);
}

export async function loadTextures(gl, spec) {
  const out = {};
  await Promise.all(Object.entries(spec).map(async ([name, [url, kind]]) => {
    const img = await loadImage(url);
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, kind === 'color');
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (kind === 'color') {
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    } else {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    }
    out[name] = t;
  }));
  return out;
}

const NOISE = `
float hash(vec2 p){ return fract(sin(p.x*127.1 + p.y*311.7)*43758.5453); }
float vn(vec2 p){ vec2 i=floor(p), f=p-i; vec2 u=f*f*(3.-2.*f);
  float a=hash(i), b=hash(i+vec2(1,0)), c=hash(i+vec2(0,1)), d=hash(i+vec2(1,1));
  return a+(b-a)*u.x+(c-a)*u.y+(a-b-c+d)*u.x*u.y; }
float fbm(vec2 p){ return 0.5*vn(p)+0.3*vn(p*2.03+17.)+0.2*vn(p*4.01+31.); }
`;

const FULLSCREEN_VS = `#version 300 es
in vec2 aP; void main(){ gl_Position = vec4(aP,0,1); }`;

// Moss fronts at quarter resolution. Stores the signed lead of the furthest front
// (px, R - effective distance) so the full-res pass can grow fine filaments off it.
// Effective distance is shortened along thin, domain-warped ridge lines, so fronts
// push out branching tendrils ahead of the main body.
const COVER_FS = `#version 300 es
precision highp float;
uniform vec2 uRes, uImg; uniform float uT, uYS;
uniform int uNS, uNK; uniform vec3 uSeeds[${MAXK}]; uniform vec2 uKeys[${MAXK}];
out vec4 o;
${NOISE}
void main(){
  vec2 p = gl_FragCoord.xy / uRes * uImg;           // row 0 of this target = image top
  float dk = 1e9;
  for(int i=0;i<${MAXK};i++){ if(i>=uNK) break; vec2 d=p-uKeys[i]; d.y*=uYS; dk=min(dk,length(d)); }
  float n = fbm(p*0.006);
  vec2 w = vec2(fbm(p*0.004), fbm(p*0.004 + 9.)) * 5.;
  float ridge = pow(1. - abs(2.*fbm(p*0.011 + w) - 1.), 4.);     // branching channels
  float v = -1e3;
  for(int i=0;i<${MAXK};i++){
    if(i>=uNS) break;
    vec3 s = uSeeds[i]; float dt = uT - s.z; if(dt < 0.) continue;
    vec2 d = p - s.xy; d.y *= uYS;
    float de = max(length(d) - ${MOSS.borderGain.toFixed(3)}*max(dk-${MOSS.border.toFixed(1)},0.), 0.) * (1. + ${MOSS.noiseAmp.toFixed(3)}*n);
    float x = min(dt/${MOSS.T.toFixed(3)}, 1.); float e = 1. - pow(1.-x, 3.);
    float R = ${MOSS.R0.toFixed(1)} + (${MOSS.Rmax.toFixed(1)}-${MOSS.R0.toFixed(1)})*e;
    float lead = ${MOSS.branch.toFixed(1)} * ridge * smoothstep(0., 0.25, dt);   // tendrils need a moment to form
    v = max(v, R - de + lead);
  }
  o = vec4(clamp(v, -127., 128.)/255. + 0.5, 0., 0., 1.);
}`;

const MAIN_FS = `#version 300 es
precision highp float;
uniform vec2 uImg, uCanvas, uSkirt; uniform vec3 uCam;
uniform sampler2D uBase, uKeyId, uShadow, uMoss, uCov;
uniform float uDepth[${MAXK}];
out vec4 o;
${NOISE}
int keyAt(vec2 uv){ return int(texture(uKeyId, uv).r*255.+0.5); }
void main(){
  // fixed camera: canvas shows the image around uCam.xy magnified by uCam.z
  vec2 p = uCam.xy + (vec2(gl_FragCoord.x, uCanvas.y - gl_FragCoord.y) / uCanvas - 0.5) * uImg / uCam.z;
  vec2 uv = p / uImg;
  vec3 col = texture(uBase, uv).rgb;
  int id = keyAt(uv);
  if(id > 0){
    float d = uDepth[id];
    if(d > 0.001){
      // the cap travels down into its housing: its top moves, its front skirt is swallowed,
      // the gap behind it deepens and the cap itself falls slightly out of the light
      vec2 suv = (p - uSkirt*d) / uImg;
      vec3 s = textureGrad(uBase, suv, dFdx(uv), dFdy(uv)).rgb;
      col = keyAt(suv) == id ? s * (1. - 0.09*d) : s * mix(1., 0.6, smoothstep(0., 0.5, d));
    }
  }
  float v = (texture(uCov, uv).r - 0.5) * 255.;      // px the front has passed this point by
  vec4 sh = texture(uShadow, uv);
  float cs = smoothstep(0., 70., v);
  col = col*(1. - sh.a*cs) + sh.rgb*cs;
  vec4 m = texture(uMoss, uv);
  if(m.a > 0.){
    // fine filaments run ahead of the coarse front; the edge itself stays ragged, never a hard line
    vec2 w = vec2(fbm(p*0.02), fbm(p*0.02 + 4.)) * 3.;
    float fil = pow(1. - abs(2.*fbm(p*0.045 + w) - 1.), 3.);
    float c = clamp((v + 24.*fil + 10.*(fbm(p*0.11) - 0.5) - 4.) / 12., 0., 1.);
    // young moss is thinner and a little paler; it thickens as the front moves on
    float young = 1. - smoothstep(8., 95., v);
    vec3 mc = m.rgb * mix(vec3(1.), vec3(1.1,1.12,0.9), young);
    float k = c * mix(1., 0.78, young);
    col = col*(1. - m.a*k) + mc*k;
  }
  o = vec4(col, 1.);
}`;

const SHAPE = `
float vn1(float x){ float i=floor(x), f=x-i; float u=f*f*(3.-2.*f);
  return mix(fract(sin(i*91.7)*4375.55), fract(sin((i+1.)*91.7)*4375.55), u); }
float eoc(float x){ x=clamp(x,0.,1.); return 1.-pow(1.-x,3.); }
float back(float x, float s){ x=clamp(x,0.,1.); return 1.+(s+1.)*pow(x-1.,3.)+s*pow(x-1.,2.); }
mat2 rot(float a){ return mat2(cos(a), sin(a), -sin(a), cos(a)); }
`;

// Plant mesh: every cluster deforms around its own root. Strips of a cluster grow at
// different rates, so blades emerge one after another rather than as one scaled sprite.
const PLANT_VS = `#version 300 es
in vec2 aG;
uniform vec2 uImg, uRoot; uniform vec4 uBox;
uniform float uH, uP, uT, uSeed, uSway, uBreeze, uBend, uAng; uniform int uKind;
uniform vec3 uCam; uniform vec4 uPerch; uniform vec2 uPerchD;
out vec2 vUV; out vec2 vP;
${SHAPE}
void main(){
  vec2 p = mix(uBox.xy, uBox.zw, aG);
  vUV = p / uImg; vP = p;
  vec2 q = p - uRoot;
  float hf = clamp(-q.y/uH, 0., 1.4);
  if(uKind == 0){
    // grass: bottom-anchored, strip-by-strip emergence; blades start bunched and leaning, then fan out and straighten
    float k = vn1(p.x*0.045 + uSeed*37.);
    float pl = clamp((uP - 0.32*k)/0.68, 0., 1.);
    float e = back(pl, 1.25);
    float lean = (1. - e) * (uBend + 0.4*(k - 0.5)) * uH * hf*hf;
    q = vec2(q.x*mix(0.45, 1., eoc(pl)) + lean, q.y*mix(0.05, 1., e));
  } else if(uKind == 1){
    // clover/fern: folded and curled like a crozier; the base unfolds first, the tip last
    float pl = clamp((uP - 0.38*min(hf, 1.))/0.62, 0., 1.);
    float e = eoc(pl);
    float rise = back(clamp(uP/0.7, 0., 1.), 0.6);
    q = vec2(q.x*mix(0.05, 1., e), q.y*mix(0.18, 1., rise));
    q = rot(uAng * pow(1. - e, 1.4) * (0.3 + 1.15*min(hf, 1.2))) * q;
  } else {
    // flowers, stage 1: the stem climbs over the first half (heads bloom in the fragment stage)
    float k = vn1(p.x*0.05 + uSeed*41.);
    float pl = clamp((clamp(uP/0.5, 0., 1.) - 0.2*k)/0.8, 0., 1.);
    float e = back(pl, 0.9);
    q = vec2(q.x*mix(0.7, 1., eoc(pl)) + (1. - e)*uBend*0.7*uH*hf*hf, q.y*mix(0.06, 1., e));
  }
  // life after growth: cluster sway (from JS: slow breeze + key-press nudges) plus a
  // per-vertex flutter whose phase varies across the plant, so nothing moves in sync
  float ph = p.x*0.021 + p.y*0.013 + uSeed*6.283;
  float flutter = uBreeze * hf*hf * (sin(uT*(1.6 + 0.9*uSeed) + ph) + 0.45*sin(uT*(3.3 + uSeed) + ph*1.7));
  q.x += uSway*pow(hf, 1.6) + flutter;
  // a perched butterfly weighs the flower head down (uPerch: centre, radius)
  if(uPerch.z > 0.){ vec2 d = p - uPerch.xy; q += uPerchD * exp(-dot(d,d)/(2.*uPerch.z*uPerch.z)); }
  vec2 pp = uRoot + q;
  vec2 c = (pp - uCam.xy) * uCam.z / uImg + 0.5;
  gl_Position = vec4(c.x*2.-1., 1.-c.y*2., 0., 1.);
}`;

const PLANT_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex, uMeta; uniform vec2 uImg;
uniform float uId, uP, uKindF, uFresh; uniform vec4 uHeads[8]; uniform int uNH;
in vec2 vUV; in vec2 vP; out vec4 o;
${NOISE}
${SHAPE}
void main(){
  vec4 m = texture(uMeta, vUV);
  bool mine = abs(m.g*255. - uId) < 0.5;
  bool flower = uKindF > 1.5;
  // structural reveal runs along the plant from its root and leads the geometry,
  // so growth reads as shape change; its edge is broad and noisy, never a hard line
  float front = uKindF < 0.5 ? 1.25*eoc(uP/0.5) : uKindF < 1.5 ? 1.25*eoc(uP/0.55) : 0.76*eoc(uP/0.42);
  float bloom = clamp((uP - 0.45)/0.55, 0., 1.);
  bool inHead = false;
  for(int i=0;i<8;i++){ if(i>=uNH) break; if(length(vP - uHeads[i].xy) < uHeads[i].z) inHead = true; }
  vec4 col = vec4(0.);
  if(mine){
    vec4 c = texture(uTex, vUV);
    bool petal = flower && m.r > 0.735;
    if(!petal){
      float ord = m.r + (fbm(vP*0.07) - 0.5)*0.09;
      col = c * (1. - smoothstep(front - 0.14, front, ord));
      float fresh = smoothstep(front - 0.35, front, ord) * uFresh;
      col.rgb = mix(col.rgb, col.rgb*vec3(1.08,1.12,0.9), fresh);
    } else if(!inHead){
      col = c * smoothstep(0.1, 0.5, bloom);
    }
  }
  if(flower){
    // stage 2: each head starts as a small, twisted, greenish bud and opens to full size
    vec2 g = dFdx(vUV), gy = dFdy(vUV);
    for(int i=0;i<8;i++){
      if(i>=uNH) break;
      vec4 h = uHeads[i];
      vec2 d = vP - h.xy;
      if(length(d) > h.z) continue;
      float bp = clamp((bloom - 0.35*h.w)/(1. - 0.35*h.w), 0., 1.);
      if(bp <= 0.) continue;
      float s = mix(0.16, 1., back(bp, 1.1));
      float a = (1. - eoc(bp)) * (h.w > 0.5 ? 0.9 : -0.9);
      vec2 suv = (h.xy + rot(-a)*d/s) / uImg;
      vec4 sm = texture(uMeta, suv);
      if(abs(sm.g*255. - uId) > 0.5 || sm.r < 0.735) continue;
      vec4 pc = textureGrad(uTex, suv, g/s, gy/s) * smoothstep(0., 0.12, bp);
      pc.rgb *= mix(vec3(0.74, 0.84, 0.6), vec3(1.), eoc(bp*1.3));
      col = pc + col*(1. - pc.a);
    }
  }
  if(col.a < 0.002) discard;
  o = col;
}`;

// Butterfly: three parts (body, left wing, right wing) cut from one texture. Each wing
// hinges about its own root line along the thorax and is a real 3D plane: it is rotated,
// flexes at the tip, then the whole bug is oriented (yaw/pitch/roll) and projected with
// the photograph's ~39° camera and a mild perspective. The shadow pass reuses the same
// geometry, dropped along the light onto the surface below and softened with height.
const BF_VS = `#version 300 es
in vec2 aG;
uniform vec2 uImg; uniform vec3 uCam;
uniform float uTexN, uScale, uTh, uLag, uSE, uCE, uZs; uniform int uPart, uShadow;
uniform vec2 uC, uFwd, uSide, uHinge, uLight;
uniform vec3 uAnchor; uniform mat3 uR;
out vec2 vUV; out vec3 vN; out float vH;
void main(){
  vec2 tp = aG * uTexN;
  vUV = tp / uTexN;
  vec2 rel = tp - uC;
  float X = dot(rel, uSide), Y = dot(rel, uFwd), Z = 0.;
  vec3 n = vec3(0., 0., 1.);
  if(uPart > 0){
    float sgn = uPart == 1 ? -1. : 1.;
    float h = uPart == 1 ? uHinge.x : uHinge.y;
    float d = (X - h)*sgn;
    float dn = max(d, 0.) / (uTexN*0.45);
    // tips trail the stroke; the hindwing trails a little more than the forewing
    float th = uTh - uLag*dn*(1. + 0.5*clamp(-Y/(uTexN*0.25), 0., 1.));
    if(d > 0.){ X = h + sgn*d*cos(th); Z = d*sin(th); }   // the root rim under the body stays put
    n = vec3(-sgn*sin(th), 0., cos(th));
  }
  vec3 o = uR * (vec3(X, Y, Z) * uScale);
  vN = uR * n;
  vec2 sp;
  if(uShadow == 1){
    float hz = max(uAnchor.z + o.z - uZs, 0.);
    vH = hz;
    sp = vec2(uAnchor.x + o.x + uLight.x*hz, uAnchor.y - (o.y + uLight.y*hz)*uSE - uZs*uCE);
  } else {
    vH = 0.;
    float dc = -o.y*uCE + o.z*uSE;            // toward the camera
    float k = 2600. / (2600. - dc);
    sp = vec2(uAnchor.x + o.x*k, uAnchor.y - uAnchor.z*uCE - (o.y*uSE + o.z*uCE)*k);
  }
  vec2 c = (sp - uCam.xy) * uCam.z / uImg + 0.5;
  gl_Position = vec4(c.x*2.-1., 1.-c.y*2., 0., 1.);
}`;

const BF_FS = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D uTex, uParts; uniform int uPart, uShadow; uniform float uSE, uCE, uShA;
in vec2 vUV; in vec3 vN; in float vH; out vec4 o;
void main(){
  if(uShadow == 1){
    float lod = log2(1. + vH*0.45) + 2.2;
    float m = textureLod(uParts, vUV, lod)[uPart] * textureLod(uTex, vUV, lod).a;
    float a = m * uShA * exp(-vH/38.);   // only parts close to the surface cast a visible shadow
    if(a < 0.002) discard;
    o = vec4(vec3(0.16, 0.12, 0.05)*a, a);   // warm, like the photograph's own shadows
    return;
  }
  vec4 c = texture(uTex, vUV) * texture(uParts, vUV)[uPart];
  if(c.a < 0.002) discard;
  vec3 V = vec3(0., -uCE, uSE), L = normalize(vec3(-0.35, 0.45, 0.82));
  vec3 n = normalize(vN);
  if(dot(n, V) < 0.){
    // seen from beneath: the paler, duller underside, lit through the membrane
    n = -n;
    float g = dot(c.rgb, vec3(0.3, 0.55, 0.15));
    c.rgb = mix(c.rgb, vec3(g), 0.35) * vec3(0.78, 0.74, 0.68);
  }
  float flatLit = 0.7 + 0.42*L.z;
  c.rgb *= (0.7 + 0.42*max(dot(n, L), 0.)) / flatLit;
  o = c;
}`;

// Legs: thin, feathered strokes in image space (built per frame in JS), drawn under the body.
const LEG_VS = `#version 300 es
in vec2 aP; in float aS;
uniform vec2 uImg; uniform vec3 uCam;
out float vS;
void main(){
  vS = aS;
  vec2 c = (aP - uCam.xy) * uCam.z / uImg + 0.5;
  gl_Position = vec4(c.x*2.-1., 1.-c.y*2., 0., 1.);
}`;
const LEG_FS = `#version 300 es
precision highp float;
uniform vec4 uCol; in float vS; out vec4 o;
void main(){ float a = uCol.a * (1. - smoothstep(0.35, 1., abs(vS))); o = vec4(uCol.rgb*a, a); }`;

function program(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) + '\n' + src);
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = new Proxy({}, { get: (c, k) => (k in c ? c[k] : (c[k] = gl.getUniformLocation(p, k))) });
  return { p, u };
}

export function createRenderer(gl, IMG, tex, cam) {
  const cover = program(gl, FULLSCREEN_VS, COVER_FS);
  const main = program(gl, FULLSCREEN_VS, MAIN_FS);
  const plant = program(gl, PLANT_VS, PLANT_FS);
  const bfly = program(gl, BF_VS, BF_FS);
  const legp = program(gl, LEG_VS, LEG_FS);
  const legVAO = gl.createVertexArray(), legBuf = gl.createBuffer();
  gl.bindVertexArray(legVAO);
  gl.bindBuffer(gl.ARRAY_BUFFER, legBuf);
  const lpLoc = gl.getAttribLocation(legp.p, 'aP'), lsLoc = gl.getAttribLocation(legp.p, 'aS');
  gl.enableVertexAttribArray(lpLoc); gl.vertexAttribPointer(lpLoc, 2, gl.FLOAT, false, 12, 0);
  gl.enableVertexAttribArray(lsLoc); gl.vertexAttribPointer(lsLoc, 1, gl.FLOAT, false, 12, 8);

  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const fsVAO = gl.createVertexArray();
  gl.bindVertexArray(fsVAO);
  for (const pr of [cover, main]) {
    const loc = gl.getAttribLocation(pr.p, 'aP');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  }

  // subdivided grid so roots can bend and stretch the mesh smoothly
  const N = 18, verts = [], idx = [];
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) verts.push(i / N, j / N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const plantVAO = gl.createVertexArray();
  gl.bindVertexArray(plantVAO);
  const vb = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vb);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
  const gLoc = gl.getAttribLocation(plant.p, 'aG');
  gl.enableVertexAttribArray(gLoc);
  gl.vertexAttribPointer(gLoc, 2, gl.FLOAT, false, 0, 0);
  const ib = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
  const nIdx = idx.length;

  // finer grid for the butterfly so the wings can flex smoothly
  const BN = 40, bv = [], bi = [];
  for (let j = 0; j <= BN; j++) for (let i = 0; i <= BN; i++) bv.push(i / BN, j / BN);
  for (let j = 0; j < BN; j++) for (let i = 0; i < BN; i++) {
    const a = j * (BN + 1) + i, b = a + 1, c = a + BN + 1, d = c + 1;
    bi.push(a, b, c, b, d, c);
  }
  const bfVAO = gl.createVertexArray();
  gl.bindVertexArray(bfVAO);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(bv), gl.STATIC_DRAW);
  const bLoc = gl.getAttribLocation(bfly.p, 'aG');
  gl.enableVertexAttribArray(bLoc);
  gl.vertexAttribPointer(bLoc, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(bi), gl.STATIC_DRAW);
  const nBi = bi.length;

  // coverage target
  const CW = IMG.w / 4, CH = Math.round(IMG.h / 4);
  const covTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, covTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, CW, CH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]])
    gl.texParameteri(gl.TEXTURE_2D, k, v);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, covTex, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  const seedBuf = new Float32Array(MAXK * 3), keyBuf = new Float32Array(MAXK * 2);
  const bind = (unit, t, loc) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(loc, unit); };
  let curLayer = null;

  return {
    coverage(seeds, t, keyCentres, ys) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, CW, CH);
      gl.disable(gl.BLEND);
      gl.useProgram(cover.p);
      gl.bindVertexArray(fsVAO);
      seeds.slice(0, MAXK).forEach((s, i) => seedBuf.set([s.x, s.y, s.t], i * 3));
      keyCentres.slice(0, MAXK).forEach((k, i) => keyBuf.set(k, i * 2));
      const u = cover.u;
      gl.uniform2f(u.uRes, CW, CH); gl.uniform2f(u.uImg, IMG.w, IMG.h);
      gl.uniform1f(u.uT, t); gl.uniform1f(u.uYS, ys);
      gl.uniform1i(u.uNS, Math.min(seeds.length, MAXK)); gl.uniform1i(u.uNK, Math.min(keyCentres.length, MAXK));
      gl.uniform3fv(u['uSeeds[0]'], seedBuf); gl.uniform2fv(u['uKeys[0]'], keyBuf);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    },
    main(depth, skirt) {
      const W = gl.canvas.width, H = gl.canvas.height;
      gl.viewport(0, 0, W, H);
      gl.disable(gl.BLEND);
      gl.useProgram(main.p);
      gl.bindVertexArray(fsVAO);
      const u = main.u;
      gl.uniform2f(u.uImg, IMG.w, IMG.h); gl.uniform2f(u.uCanvas, W, H);
      gl.uniform3f(u.uCam, cam.cx, cam.cy, cam.zoom);
      // keycap travel: ~55% of the skirt height, clearly readable at a glance
      gl.uniform2f(u.uSkirt, skirt[0] * 0.55, skirt[1] * 0.55);
      gl.uniform1fv(u['uDepth[0]'], depth);
      bind(0, tex.base, u.uBase); bind(1, tex.keyid, u.uKeyId); bind(2, tex.shadow, u.uShadow);
      bind(3, tex.moss, u.uMoss); bind(4, covTex, u.uCov);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      curLayer = null;
    },
    beginLayer(layer) {
      gl.useProgram(plant.p);
      gl.bindVertexArray(plantVAO);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const u = plant.u;
      gl.uniform2f(u.uImg, IMG.w, IMG.h);
      gl.uniform3f(u.uCam, cam.cx, cam.cy, cam.zoom);
      bind(0, tex[layer], u.uTex); bind(1, tex[layer + '-meta'], u.uMeta);
      curLayer = layer;
    },
    cluster(c, pose, t) {
      const u = plant.u;
      gl.uniform4f(u.uBox, ...c.bbox);
      gl.uniform2f(u.uRoot, c.root[0], c.root[1]);
      gl.uniform1f(u.uH, c.h);
      gl.uniform1i(u.uKind, c.k); gl.uniform1f(u.uKindF, c.k);
      gl.uniform1f(u.uP, pose.p); gl.uniform1f(u.uT, t); gl.uniform1f(u.uSeed, c.seed);
      gl.uniform1f(u.uSway, pose.sway); gl.uniform1f(u.uBreeze, pose.breeze);
      gl.uniform1f(u.uBend, c.bend); gl.uniform1f(u.uAng, c.ang);
      gl.uniform1f(u.uId, c.id); gl.uniform1f(u.uFresh, pose.fresh);
      gl.uniform1i(u.uNH, c.heads.length);
      if (c.heads.length) gl.uniform4fv(u['uHeads[0]'], c.headBuf);
      const pr = pose.perch;
      gl.uniform4f(u.uPerch, pr ? pr.x : 0, pr ? pr.y : 0, pr ? pr.r : 0, 0);
      gl.uniform2f(u.uPerchD, pr ? pr.dx : 0, pr ? pr.dy : 0);
      gl.drawElements(gl.TRIANGLES, nIdx, gl.UNSIGNED_SHORT, 0);
    },
    // b: pose from butterfly.js; rig: texture geometry; R: rotation; shadow: { zs, alpha }
    butterfly(b, rig, R, shadow, SE, CE, bt, legs) {
      gl.useProgram(bfly.p);
      gl.bindVertexArray(bfVAO);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const u = bfly.u;
      gl.uniform2f(u.uImg, IMG.w, IMG.h);
      gl.uniform3f(u.uCam, cam.cx, cam.cy, cam.zoom);
      gl.uniform1f(u.uTexN, rig.size); gl.uniform1f(u.uScale, rig.scale);
      gl.uniform2f(u.uC, ...rig.centre); gl.uniform2f(u.uFwd, ...rig.fwd); gl.uniform2f(u.uSide, ...rig.side);
      gl.uniform2f(u.uHinge, rig.hingeLeft, rig.hingeRight);
      gl.uniform3f(u.uAnchor, b.x, b.yg, b.z);
      gl.uniformMatrix3fv(u.uR, false, R);
      gl.uniform1f(u.uSE, SE); gl.uniform1f(u.uCE, CE);
      gl.uniform1f(u.uLag, b.lag);
      gl.uniform2f(u.uLight, 0.32, -0.42);
      gl.uniform1f(u.uZs, shadow.zs); gl.uniform1f(u.uShA, shadow.alpha);
      bind(0, bt[0], u.uTex); bind(1, bt[1], u.uParts);
      const th = [0, b.thL, b.thR];
      const draw = (part, sh) => {
        gl.uniform1i(u.uPart, part); gl.uniform1i(u.uShadow, sh); gl.uniform1f(u.uTh, th[part]);
        gl.drawElements(gl.TRIANGLES, nBi, gl.UNSIGNED_SHORT, 0);
      };
      for (const part of [1, 2, 0]) draw(part, 1);
      if (legs && legs.length) {
        // legs sit under the body and wings: drawn after the shadow, before the insect
        gl.useProgram(legp.p);
        gl.bindVertexArray(legVAO);
        gl.bindBuffer(gl.ARRAY_BUFFER, legBuf);
        gl.bufferData(gl.ARRAY_BUFFER, legs, gl.DYNAMIC_DRAW);
        gl.uniform2f(legp.u.uImg, IMG.w, IMG.h);
        gl.uniform3f(legp.u.uCam, cam.cx, cam.cy, cam.zoom);
        gl.uniform4f(legp.u.uCol, 0.11, 0.085, 0.06, 0.95);
        gl.drawArrays(gl.TRIANGLES, 0, legs.length / 3);
        gl.useProgram(bfly.p);
        gl.bindVertexArray(bfVAO);
      }
      // painter's order: wings sorted far to near; the body sits between them when they are
      // raised over the back and on top when they dip below it
      const toCam = (part) => {
        const s = part === 1 ? -1 : 1, t = th[part];
        const X = s * Math.cos(t), Z = Math.sin(t);
        const wy = R[0] * X + R[6] * Z, wy2 = R[1] * X + R[7] * Z, wz = R[2] * X + R[8] * Z;
        return -wy2 * CE + wz * SE + 0 * wy;
      };
      const wingsOrder = toCam(1) < toCam(2) ? [1, 2] : [2, 1];
      const low = (b.thL + b.thR) / 2 < 0;
      const order = low ? [...wingsOrder, 0] : [wingsOrder[0], 0, wingsOrder[1]];
      for (const part of order) draw(part, 0);
    },
  };
}
