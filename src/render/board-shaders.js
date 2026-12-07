"use strict";

const BoardShaders = (function () {
  // GLSL ES 1.00 Shaders
  var FLUID_VS = `varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

  var FLUID_FS = `varying vec2 vUv;
uniform sampler2D uBoardTex;
uniform float uCupRatio;
uniform float uGridSize;
uniform float uTime;
uniform vec4 uRipples[8];
uniform bool uCafe;
uniform bool uMatcha;

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p); vec2 f = fract(p);
  f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1.0,0.0)), f.x),
             mix(hash(i+vec2(0.0,1.0)), hash(i+vec2(1.0,1.0)), f.x), f.y);
}

vec4 sampleCell(int ix, int iy){
  if(ix < 0 || iy < 0 || ix >= int(uGridSize) || iy >= int(uGridSize)) return vec4(0.0);
  vec2 uv = (vec2(float(ix), float(iy)) + 0.5) / 10.0;
  return texture2D(uBoardTex, uv);
}

void evalField(vec2 gPos, out float field, out vec2 grad, out float colorMix, out float energyOut, out float bounceOut){
  int cx = int(floor(gPos.x));
  int cy = int(floor(gPos.y));
  field = 0.0;
  grad = vec2(0.0);
  float cSum = 0.0;
  float eSum = 0.0;
  float bSum = 0.0;
  float wSum = 0.0;
  float R = 0.98;

  for(int dy = -1; dy <= 1; dy++){
    for(int dx = -1; dx <= 1; dx++){
      int ix = cx + dx;
      int iy = cy + dy;
      vec4 cd = sampleCell(ix, iy);
      float pres = cd.r * 1.25;
      if(pres > 0.01){
        vec2 center = vec2(float(ix) + 0.5, float(iy) + 0.5);
        vec2 d = gPos - center;
        float r2 = dot(d, d);
        float effR = R * clamp(pres, 0.2, 1.18);
        float R2 = effR * effR;
        if(r2 < R2){
          float q = 1.0 - r2 / R2;
          float sPres = min(1.0, pres * 1.15);
          float w = q * q * sPres;
          float dw = -4.0 * q / R2 * sPres;
          field += w;
          grad += d * dw;
          cSum += cd.g * w;
          eSum += cd.b * w;
          bSum += (cd.a - 0.5) * 2.0 * w;
          wSum += w;
        }
      }
    }
  }
  if(wSum > 1e-4){
    colorMix = cSum / wSum;
    energyOut = eSum / wSum;
    bounceOut = bSum / wSum;
  } else {
    colorMix = 0.5; energyOut = 0.0; bounceOut = 0.0;
  }
}

void main(){
  vec2 uv = vec2(vUv.x, 1.0 - vUv.y);
  float stream = 0.0;
  if (uCupRatio >= 0.0) {
    // Differential rotation pulls adjoining patches into ribbons. Each ring
    // retains its area and the rim stays anchored to the final board.
    vec2 p = uv * 2.0 - 1.0;
    float r = length(p);
    float twist = (1.0 - smoothstep(0.0, 1.0, r))
      * (1.7 * sin(uTime * 0.85 - r * 3.0) + 0.8 * sin(uTime * 1.4 + r * 5.0));
    float cs = cos(twist), sn = sin(twist);
    p = vec2(cs*p.x - sn*p.y, sn*p.x + cs*p.y);
    // Fit the square board into the round surface, including its corner cells.
    // Concentric disk-to-square map gives equal-sized cells equal area.
    float angle = atan(p.y, p.x + 0.000001) * 1.27323954;
    float side = floor((angle + 1.0) * 0.5);
    float along = angle - 2.0 * side;
    vec2 square = vec2(1.0, along);
    if (side == 1.0) square = vec2(-along, 1.0);
    else if (side == -1.0) square = vec2(along, -1.0);
    else if (abs(side) == 2.0) square = vec2(-1.0, -along);
    uv = 0.5 + 0.5 * min(r, 1.0) * square;
    stream = sin(9.0*p.x + 4.0*sin(3.0*p.y + uTime*0.7) - uTime*1.4);
  }
  vec2 gPos = uv * uGridSize;
  float field; vec2 grad; float colorMix; float energy; float bounce;
  evalField(gPos, field, grad, colorMix, energy, bounce);

  if (uCupRatio >= 0.0) {
    float coverage = smoothstep(0.02, 0.40, field);
    float blend = mix(uCupRatio, colorMix, coverage);
    blend = clamp(blend + 0.20 * stream * (1.0 - abs(2.0*blend - 1.0)), 0.0, 1.0);
    vec3 milk = uMatcha ? vec3(0.984,0.969,0.925) : vec3(0.985, 0.962, 0.918);
    vec3 latte = uMatcha ? vec3(0.455,0.635,0.365) : vec3(0.600, 0.370, 0.195);
    vec3 coffee = uMatcha ? vec3(0.110,0.310,0.165) : vec3(0.068, 0.032, 0.015);
    vec3 drink = blend < 0.5 ? mix(milk, latte, blend*2.0) : mix(latte, coffee, blend*2.0 - 1.0);
    float sheen = smoothstep(0.65, 1.0, stream) * 0.085;
    // A single-colour finish still shows moving folds in its own liquid.
    float shade = 1.0 - 0.15 * smoothstep(0.15, 1.0, -stream);
    gl_FragColor = vec4(mix(drink * shade, vec3(1.0, 0.93, 0.82), sheen), 1.0);
    return;
  }

  // Subtle capillary wobble
  float cap = (noise(gPos * 3.8 + vec2(uTime * 0.65, -uTime * 0.5)) - 0.5) * (0.016 + energy * 0.04);
  float fVal = field + cap;
  float T = 0.36;

  // Soft contact shadow around liquid
  float shadowF = smoothstep(T - 0.20, T, fVal);
  if(fVal < T - 0.015){
    float shAlpha = shadowF * 0.34;
    if(shAlpha < 0.01) discard;
    gl_FragColor = vec4(0.01, 0.05, 0.03, shAlpha);
    return;
  }

  // Ripple height perturbation
  float rH = 0.0;
  vec2 rGrad = vec2(0.0);
  for(int i = 0; i < 8; i++){
    vec4 rp = uRipples[i];
    float dt = uTime - rp.z;
    if(dt > 0.0 && dt < 1.8 && rp.w > 0.01){
      vec2 dv = gPos - rp.xy;
      float dist = length(dv);
      float rad = dt * 3.2;
      float env = exp(-pow((dist - rad) * 2.8, 2.0)) * exp(-dt * 1.9) * rp.w;
      float s = sin((dist - rad) * 14.0);
      rH += s * env * 0.08;
      rGrad += normalize(dv + 1e-4) * cos((dist - rad) * 14.0) * env * 0.45;
    }
  }

  // Analytic 3D dome normal (glossy rounded rim, silky smooth interior with no grid-intersection dimples)
  float edge = clamp((fVal - T) / 0.45, 0.0, 1.0);
  float steep = mix(2.1, 0.04, smoothstep(0.0, 0.80, edge));
  vec2 nXY = -grad * steep + rGrad + vec2(noise(gPos*5.0 + uTime*0.8)-0.5, noise(gPos*5.0 - uTime*0.7)-0.5) * (0.04 + energy*0.14);
  vec3 N = normalize(vec3(nXY.x, 1.0 + bounce * 0.35, nXY.y));
  vec3 V = normalize(vec3(0.0, 0.92, 0.39));

  // Domain-warped marble ink swirl
  float swirlStrength = (1.0 - abs(colorMix - 0.5) * 2.0) * 0.32 + energy * 0.25;
  vec2 swP = gPos * 2.6 + vec2(uTime * 0.22, -uTime * 0.18);
  float w1 = noise(swP);
  float w2 = noise(swP * 1.7 + vec2(w1 * 2.4, -w1 * 2.1));
  float marble = clamp(colorMix + (w2 - 0.5) * swirlStrength, 0.0, 1.0);

  vec3 pureWhite = vec3(0.95, 0.96, 0.97);
  vec3 pureBlack = vec3(0.035, 0.04, 0.045);
  vec3 baseCol = mix(pureWhite, pureBlack, marble);
  if (uCafe) {
    vec3 milk = uMatcha ? vec3(0.984,0.969,0.925) : vec3(0.985, 0.962, 0.918);
    vec3 caramel = uMatcha ? vec3(0.455,0.635,0.365) : vec3(0.600, 0.370, 0.195);
    vec3 coffee = uMatcha ? vec3(0.110,0.310,0.165) : vec3(0.068, 0.032, 0.015);
    baseCol = marble < 0.5 ? mix(milk, caramel, marble * 2.0)
      : mix(caramel, coffee, (marble - 0.5) * 2.0);
  }

  // Two-light studio softbox shading + Fresnel clearcoat
  vec3 L1 = normalize(vec3(-0.45, 0.85, 0.35));
  vec3 L2 = normalize(vec3(0.55, 0.72, -0.4));
  float diff1 = max(dot(N, L1), 0.0);
  float diff2 = max(dot(N, L2), 0.0);
  vec3 H1 = normalize(L1 + V);
  vec3 H2 = normalize(L2 + V);
  float spec1 = pow(max(dot(N, H1), 0.0), 72.0);
  float spec2 = pow(max(dot(N, H2), 0.0), 28.0);
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2);

  vec3 lit = baseCol * (0.42 + diff1 * 0.52 + diff2 * 0.22);
  if (uCafe) {
    float rimOnly = 1.0 - smoothstep(0.0, 0.55, edge);
    lit = baseCol * (0.58 + diff1 * 0.25 + diff2 * 0.10);
    if (uMatcha) {
      lit += vec3(0.98,0.98,0.91) * spec1 * 0.25 * rimOnly;
      lit += vec3(0.45,0.60,0.33) * abs(rH) * 0.12 * rimOnly;
    } else {
      lit += vec3(1.0, 0.94, 0.87) * (spec1 * 0.28 + fresnel * 0.08) * rimOnly;
      lit += vec3(0.72, 0.38, 0.17) * abs(rH) * 0.23;
    }
  } else {
    lit += vec3(1.0) * (spec1 * 0.95 + spec2 * 0.32);
    lit += mix(vec3(0.65, 0.85, 0.78), vec3(0.95), 0.5) * fresnel * 0.38;
    lit += vec3(0.7, 0.95, 0.85) * abs(rH) * 0.65;
  }

  float aa = smoothstep(T - 0.015, T + 0.015, fVal);
  gl_FragColor = vec4(lit, aa);
}`;

  // Melting Pedestal Shader
  var PEDESTAL_VS = `uniform float uTime;
varying vec3 vNormal;
varying vec3 vWorldPos;
varying vec2 vUv;
void main(){
  vUv = uv;
  vec3 pos = position;
  // Melt downward & bulge outward near bottom of pedestal
  float bottomFactor = smoothstep(0.6, -1.1, pos.y);
  float wave = sin(pos.x * 1.4 + uTime * 1.1) * cos(pos.z * 1.4 - uTime * 0.9);
  float wave2 = sin((pos.x + pos.z) * 2.2 - uTime * 1.5);
  float expand = bottomFactor * (0.28 + 0.12 * wave + 0.06 * wave2);
  vec2 horiz = pos.xz;
  float len = length(horiz);
  if(len > 0.01) pos.xz += (horiz / len) * expand;
  pos.y -= bottomFactor * (0.06 + 0.05 * wave);
  vec4 wp = modelMatrix * vec4(pos, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

  var PEDESTAL_FS = `uniform float uTime;
uniform float uBlackRatio;
uniform bool uCafe;
uniform bool uMatcha;
varying vec3 vNormal;
varying vec3 vWorldPos;
varying vec2 vUv;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p); vec2 f = fract(p);
  f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1.0,0.0)), f.x),
             mix(hash(i+vec2(0.0,1.0)), hash(i+vec2(1.0,1.0)), f.x), f.y);
}
void main(){
  vec3 N = normalize(vNormal);
  vec3 L = normalize(vec3(-0.4, 0.85, 0.45));
  vec3 V = normalize(vec3(0.0, 0.7, 0.7));
  float diff = max(dot(N, L), 0.0);
  float spec = pow(max(dot(N, normalize(L + V)), 0.0), 48.0);
  float fres = pow(1.0 - max(dot(N, V), 0.0), 2.5);
  if (uCafe) {
    // Warm white ceramic, with a glazed lip where it catches the light.
    vec3 porcelain = vec3(0.98, 0.955, 0.915);
    float height = smoothstep(-2.7, -0.04, vWorldPos.y);
    float lipDistance = (vWorldPos.y + 0.14) * 8.0;
    float lightDistance = (vWorldPos.x + 1.3) * 0.72;
    float lip = exp(-lipDistance * lipDistance);
    float reflection = exp(-lightDistance * lightDistance);
    vec3 glaze = vec3(1.0, 0.985, 0.95) * (spec * 0.16 + fres * 0.045 + lip * 0.04 + reflection * height * 0.035);
    if (uMatcha) {
      vec3 wood = mix(vec3(0.086,0.047,0.024),vec3(0.231,0.137,0.078),height);
      gl_FragColor = vec4(wood * (0.8 + 0.18*diff),1.0);
      return;
    }
    gl_FragColor = vec4(porcelain * (0.71 + 0.12 * height + 0.15 * diff) + glaze, 1.0);
    return;
  }

  vec2 p = vWorldPos.xz * 0.45 + vec2(0.0, vWorldPos.y * 0.65 + uTime * 0.38);
  float n1 = noise(p);
  float n2 = noise(p * 2.1 + vec2(n1 * 2.2, -uTime * 0.25));
  float ink = smoothstep(0.5 - uBlackRatio * 0.48, 0.95 - uBlackRatio * 0.48, n2);
  vec3 col = mix(vec3(0.04, 0.06, 0.055), vec3(0.86, 0.90, 0.89), 1.0 - ink);
  vec3 finalCol = col * (0.35 + diff * 0.62) + vec3(0.92, 1.0, 0.96) * spec * 0.68 + vec3(0.15, 0.45, 0.32) * fres * 0.32;
  gl_FragColor = vec4(finalCol, 1.0);
}`;

  // Melting Spill Pool Shader
  var SPILL_VS = `varying vec2 vUv;
void main(){
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

  var SPILL_FS = `uniform float uTime;
uniform float uBlackRatio;
uniform bool uCafe;
uniform bool uMatcha;
varying vec2 vUv;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p); vec2 f = fract(p);
  f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1.0,0.0)), f.x),
             mix(hash(i+vec2(0.0,1.0)), hash(i+vec2(1.0,1.0)), f.x), f.y);
}
void main(){
  vec2 p = (vUv - 0.5) * 2.0;
  float ang = atan(p.y, p.x);
  float r = length(p);
  // Outward flowing tendrils
  float flow = noise(vec2(ang * 3.5, r * 3.0 - uTime * 0.45));
  float lobe = 0.68 + 0.16 * sin(ang * 4.0 + uTime * 0.4) + 0.14 * flow;
  float mask = smoothstep(lobe + 0.03, lobe - 0.04, r);
  if(mask < 0.01) discard;
  float sw = noise(p * 3.2 - normalize(p + 1e-4) * uTime * 0.55);
  float ink = smoothstep(0.5 - uBlackRatio * 0.48, 0.95 - uBlackRatio * 0.48, sw);
  vec3 col = mix(vec3(0.03, 0.05, 0.045), vec3(0.84, 0.89, 0.87), 1.0 - ink);
  float rim = smoothstep(lobe - 0.18, lobe - 0.03, r);
  if (uMatcha) {
    col = mix(vec3(0.086,0.047,0.024),vec3(0.455,0.635,0.365),1.0-ink);
  } else if (uCafe) {
    col = mix(vec3(0.17, 0.082, 0.033), vec3(0.69, 0.48, 0.28), 1.0 - ink);
    col += vec3(0.28, 0.15, 0.065) * rim * 0.21;
  } else {
    col += vec3(0.55, 0.92, 0.78) * rim * 0.28;
  }
  gl_FragColor = vec4(col, mask * 0.94);
}`;

  return {
    FLUID_VS,
    FLUID_FS,
    PEDESTAL_VS,
    PEDESTAL_FS,
    SPILL_VS,
    SPILL_FS
  };
})();
