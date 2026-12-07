"use strict";

const HomeFluid = (function () {
  // =========================================================
  // Home Screen Interactive WebGL1 Marble Fluid Art
  // =========================================================
  var homeCanvas = document.getElementById("homeFluidCanvas");
  var homeGL = null;
  var home2D = null;
  var homeProg = null;
  var homeUniforms = {};
  var HOME_MAX_RIPPLES = 12;
  var homeRipples = [];
  for (var hr = 0; hr < HOME_MAX_RIPPLES; hr++) homeRipples.push({ x: 0.5, y: 0.5, t: -10.0, s: 0.0 });
  var homeRipplePtr = 0;
  var homeStartTime = performance.now();
  var homePointer = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5, energy: 0.0 };
  var lastHomeMoveRippleAt = 0;

  function getHomeTimeSec() {
    return Math.max(0.0, (performance.now() - homeStartTime) * 0.001);
  }

  function addHomeRipple(clientX, clientY, strength) {
    if (session.lowGraphics) return;
    var w = Math.max(1, window.innerWidth);
    var h = Math.max(1, window.innerHeight);
    var nx = Math.max(0, Math.min(1, clientX / w));
    var ny = Math.max(0, Math.min(1, 1.0 - clientY / h));
    homePointer.tx = nx;
    homePointer.ty = ny;
    homePointer.energy = Math.min(1.5, Math.max(homePointer.energy, (strength || 1.0) * 0.9));
    homeRipples[homeRipplePtr] = {
      x: nx,
      y: ny,
      t: getHomeTimeSec() - 0.008,
      s: strength || 1.0
    };
    homeRipplePtr = (homeRipplePtr + 1) % HOME_MAX_RIPPLES;
  }

  function updateHomePointerMove(clientX, clientY, isDragging) {
    if (session.lowGraphics) return;
    var w = Math.max(1, window.innerWidth);
    var h = Math.max(1, window.innerHeight);
    var nx = Math.max(0, Math.min(1, clientX / w));
    var ny = Math.max(0, Math.min(1, 1.0 - clientY / h));
    homePointer.tx = nx;
    homePointer.ty = ny;
    homePointer.energy = Math.min(1.3, homePointer.energy + (isDragging ? 0.35 : 0.18));
    var now = performance.now();
    if (now - lastHomeMoveRippleAt > (isDragging ? 45 : 75)) {
      lastHomeMoveRippleAt = now;
      addHomeRipple(clientX, clientY, isDragging ? 0.95 : 0.58);
    }
  }

  function swapToFreshHomeCanvas() {
    if (!homeCanvas || !homeCanvas.parentNode) return;
    var fresh = document.createElement("canvas");
    fresh.id = "homeFluidCanvas";
    fresh.className = homeCanvas.className;
    homeCanvas.parentNode.replaceChild(fresh, homeCanvas);
    homeCanvas = fresh;
  }

  function initHomeFluid() {
    if (!homeCanvas) return;
    homeGL = null;
    home2D = null;
    homeProg = null;
    var hadGLContext = false;
    try {
      homeGL = homeCanvas.getContext("webgl", { alpha: false, antialias: false, depth: false }) ||
               homeCanvas.getContext("experimental-webgl", { alpha: false, antialias: false, depth: false });
      hadGLContext = !!homeGL;
    } catch (e) {
      homeGL = null;
    }

    if (homeGL) {
      var gl = homeGL;
      var vsSrc = [
        "attribute vec2 aPos;",
        "varying vec2 vUv;",
        "void main() {",
        "  vUv = aPos * 0.5 + 0.5;",
        "  gl_Position = vec4(aPos, 0.0, 1.0);",
        "}"
      ].join("\n");

      var fsSrc = [
        "#ifdef GL_FRAGMENT_PRECISION_HIGH",
        "precision highp float;",
        "#else",
        "precision mediump float;",
        "#endif",
        "varying vec2 vUv;",
        "uniform float uTime;",
        "uniform bool uCafe;",
        "uniform bool uMatcha;",
        "uniform vec2 uRes;",
        "uniform vec3 uPointer;",
        "uniform vec4 uRipples[12];",
        "",
        "float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }",
        "float noise(vec2 p){",
        "  vec2 i = floor(p); vec2 f = fract(p);",
        "  f = f*f*(3.0-2.0*f);",
        "  return mix(mix(hash(i), hash(i+vec2(1.0,0.0)), f.x),",
        "             mix(hash(i+vec2(0.0,1.0)), hash(i+vec2(1.0,1.0)), f.x), f.y);",
        "}",
        "float fbm(vec2 p){",
        "  float v = 0.0; float a = 0.5;",
        "  mat2 m = mat2(0.8, 0.6, -0.6, 0.8);",
        "  for(int i=0;i<4;i++){ v += a*noise(p); p = m*p*2.02; a *= 0.5; }",
        "  return v;",
        "}",
        "void main(){",
        "  vec2 aspect = vec2(uRes.x / max(1.0, uRes.y), 1.0);",
        "  vec2 uv = vUv;",
        "  vec2 p = (uv - 0.5) * aspect * 2.4;",
        "  float rippleH = 0.0;",
        "  vec2 rippleDisp = vec2(0.0);",
        "  if(uPointer.z > 0.005){",
        "    vec2 pVec = (uv - uPointer.xy) * aspect;",
        "    float pDist = length(pVec);",
        "    float pFall = exp(-pDist * pDist * 11.0) * uPointer.z;",
        "    vec2 pTan = vec2(-pVec.y, pVec.x);",
        "    rippleDisp += (normalize(pVec + 1e-4) * 0.16 + pTan * 0.55) * pFall;",
        "    rippleH += pFall * 0.34;",
        "  }",
        "  for(int i=0;i<12;i++){",
        "    vec4 rp = uRipples[i];",
        "    float dt = uTime - rp.z;",
        "    if(dt >= 0.0 && dt < 2.8 && rp.w > 0.01){",
        "      vec2 dvec = (uv - rp.xy) * aspect;",
        "      float dist = length(dvec);",
        "      float radius = dt * 0.58;",
        "      float ring = exp(-pow((dist - radius) * 11.0, 2.0)) * exp(-dt * 1.05) * rp.w;",
        "      float wave = sin((dist - radius) * 32.0) * ring;",
        "      rippleH += wave * 0.38;",
        "      rippleDisp += normalize(dvec + 1e-4) * wave * 0.18;",
        "    }",
        "  }",
        "  vec2 q = p + rippleDisp;",
        "  float t = uTime * 0.16;",
        "  vec2 warp1 = vec2(fbm(q + vec2(t, -t*0.7)), fbm(q + vec2(-t*0.6, t*0.9) + 4.2));",
        "  vec2 warp2 = vec2(fbm(q + 2.2*warp1 + vec2(t*0.8, 1.7)), fbm(q + 2.2*warp1 + vec2(-1.4, -t*0.7)));",
        "  float f = fbm(q + 1.9*warp2);",
        "  float ink = smoothstep(0.30, 0.70, f + rippleH * 0.72);",
        "  vec3 colBlack = uCafe ? vec3(0.06, 0.032, 0.018) : vec3(0.025, 0.055, 0.045);",
        "  vec3 colMid = uCafe ? vec3(0.30, 0.165, 0.082) : vec3(0.06, 0.24, 0.17);",
        "  vec3 colWhite = uCafe ? vec3(0.88, 0.78, 0.65) : vec3(0.84, 0.91, 0.89);",
        "  if (uMatcha) { colBlack = vec3(0.071,0.180,0.090); colMid = vec3(0.349,0.541,0.278); colWhite = vec3(0.922,0.878,0.780); }",
        "  vec3 col = mix(colBlack, colMid, smoothstep(0.15, 0.55, ink));",
        "  col = mix(col, colWhite, smoothstep(0.58, 0.92, ink));",
        "  float spec = pow(clamp(dot(normalize(vec3(warp2.x-0.5, warp2.y-0.5, 0.7) + vec3(rippleDisp*6.5, 0.0)), normalize(vec3(0.3, 0.5, 0.8))), 0.0, 1.0), 16.0);",
        "  if (uCafe) {",
        "    col = col * 0.52 + vec3(0.34, 0.20, 0.09) * spec * 0.23;",
        "    col += vec3(0.92, 0.60, 0.32) * abs(rippleH) * 0.46;",
        "  } else {",
        "    col += vec3(0.55, 0.96, 0.82) * spec * 0.32 + vec3(0.78, 1.0, 0.92) * abs(rippleH) * 0.68;",
        "  }",
        "  gl_FragColor = vec4(col, 1.0);",
        "}"
      ].join("\n");

      function compile(type, src) {
        var s = gl.createShader(type);
        if (!s) return null;
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) return null;
        return s;
      }
      var vs = compile(gl.VERTEX_SHADER, vsSrc);
      var fs = compile(gl.FRAGMENT_SHADER, fsSrc);
      if (vs && fs) {
        homeProg = gl.createProgram();
        gl.attachShader(homeProg, vs);
        gl.attachShader(homeProg, fs);
        gl.linkProgram(homeProg);
        if (gl.getProgramParameter(homeProg, gl.LINK_STATUS)) {
          gl.useProgram(homeProg);
          var buf = gl.createBuffer();
          gl.bindBuffer(gl.ARRAY_BUFFER, buf);
          gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
          var loc = gl.getAttribLocation(homeProg, "aPos");
          gl.enableVertexAttribArray(loc);
          gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
          gl.uniform1i(gl.getUniformLocation(homeProg, "uCafe"), Number(CafeTheme.isDrink()));
          gl.uniform1i(gl.getUniformLocation(homeProg, "uMatcha"), Number(CafeTheme.isMatcha()));
          homeUniforms.uTime = gl.getUniformLocation(homeProg, "uTime");
          homeUniforms.uRes = gl.getUniformLocation(homeProg, "uRes");
          homeUniforms.uPointer = gl.getUniformLocation(homeProg, "uPointer");
          homeUniforms.uRipples = gl.getUniformLocation(homeProg, "uRipples[0]") || gl.getUniformLocation(homeProg, "uRipples");
        } else {
          homeGL = null;
          homeProg = null;
        }
      } else {
        homeGL = null;
      }
    }
    if (!homeGL) {
      if (hadGLContext) swapToFreshHomeCanvas();
      home2D = homeCanvas.getContext("2d");
    }
    resizeHomeFluid();
  }

  function resizeHomeFluid() {
    if (session.lowGraphics) return;
    if (!homeCanvas) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    homeCanvas.width = Math.max(1, Math.floor(window.innerWidth * dpr));
    homeCanvas.height = Math.max(1, Math.floor(window.innerHeight * dpr));
  }

  var homeRippleFlat = new Float32Array(HOME_MAX_RIPPLES * 4);

  function renderHomeFluid(dtSec) {
    if (!homeCanvas) return;
    var t = getHomeTimeSec();
    var lerpK = Math.min(1.0, (dtSec || 0.016) * 8.0);
    homePointer.x += (homePointer.tx - homePointer.x) * lerpK;
    homePointer.y += (homePointer.ty - homePointer.y) * lerpK;
    homePointer.energy *= Math.exp(-(dtSec || 0.016) * 2.4);

    if (homeGL && homeProg) {
      var gl = homeGL;
      gl.viewport(0, 0, homeCanvas.width, homeCanvas.height);
      gl.useProgram(homeProg);
      if (homeUniforms.uTime) gl.uniform1f(homeUniforms.uTime, t);
      if (homeUniforms.uRes) gl.uniform2f(homeUniforms.uRes, homeCanvas.width, homeCanvas.height);
      if (homeUniforms.uPointer) gl.uniform3f(homeUniforms.uPointer, homePointer.x, homePointer.y, homePointer.energy);
      if (homeUniforms.uRipples) {
        for (var i = 0; i < HOME_MAX_RIPPLES; i++) {
          homeRippleFlat[i * 4] = homeRipples[i].x;
          homeRippleFlat[i * 4 + 1] = homeRipples[i].y;
          homeRippleFlat[i * 4 + 2] = homeRipples[i].t;
          homeRippleFlat[i * 4 + 3] = homeRipples[i].s;
        }
        gl.uniform4fv(homeUniforms.uRipples, homeRippleFlat);
      }
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    } else if (home2D) {
      var ctx = home2D;
      const matcha = CafeTheme.isMatcha();
      const cafe = CafeTheme.isDrink();
      const baseStops = matcha ? ["#122e17", "#598a47", "#122e17"] : cafe ? ["#170c07", "#402516", "#1d1009"] : ["#05140e", "#0d2e20", "#081b13"];
      const rippleTint = matcha ? "235, 224, 199" : cafe ? "245, 198, 143" : "167, 243, 208";
      var w = homeCanvas.width;
      var h = homeCanvas.height;
      var g = ctx.createLinearGradient(0, 0, w, h);
      baseStops.forEach((color, i) => g.addColorStop(i / 2, color));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);

      for (var b = 0; b < 5; b++) {
        var bx = w * (0.5 + 0.38 * Math.sin(t * (0.28 + b * 0.07) + b * 1.7));
        var by = h * (0.5 + 0.36 * Math.cos(t * (0.23 + b * 0.06) + b * 2.3));
        var br = Math.min(w, h) * (0.28 + 0.06 * Math.sin(t + b));
        var bg = ctx.createRadialGradient(bx, by, 0, bx, by, br);
        bg.addColorStop(0, matcha ? "rgba(235, 224, 199, 0.24)" : cafe ? "rgba(212, 141, 81, 0.24)" : b % 2 === 0 ? "rgba(210, 240, 230, 0.24)" : "rgba(16, 185, 129, 0.22)");
        bg.addColorStop(1, cafe ? "rgba(40, 20, 10, 0)" : "rgba(5, 20, 14, 0)");
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fill();
      }
      if (homePointer.energy > 0.02) {
        var px = homePointer.x * w;
        var py = (1.0 - homePointer.y) * h;
        var pg = ctx.createRadialGradient(px, py, 0, px, py, Math.min(w, h) * 0.22);
        pg.addColorStop(0, "rgba(" + rippleTint + ", " + (0.35 * homePointer.energy) + ")");
        pg.addColorStop(1, cafe ? "rgba(40, 20, 10, 0)" : "rgba(16, 185, 129, 0)");
        ctx.fillStyle = pg;
        ctx.beginPath();
        ctx.arc(px, py, Math.min(w, h) * 0.22, 0, Math.PI * 2);
        ctx.fill();
      }
      for (var k = 0; k < HOME_MAX_RIPPLES; k++) {
        var rp = homeRipples[k];
        var dt = t - rp.t;
        if (dt >= 0 && dt < 2.4 && rp.s > 0.01) {
          var rad = Math.max(2, dt * Math.min(w, h) * 0.42);
          ctx.beginPath();
          ctx.arc(rp.x * w, (1 - rp.y) * h, rad, 0, Math.PI * 2);
          ctx.strokeStyle = "rgba(" + rippleTint + ", " + (0.55 * rp.s * Math.exp(-dt * 1.25)) + ")";
          ctx.lineWidth = 3.5;
          ctx.stroke();
        }
      }
    }
  }

  function setVisible(visible) {
    session.homeActive = visible;
    if (homeCanvas) homeCanvas.classList.toggle("hidden", !visible);
  }

  return {
    getHomeTimeSec,
    addHomeRipple,
    updateHomePointerMove,
    initHomeFluid,
    resizeHomeFluid,
    renderHomeFluid,
    setVisible
  };
})();
