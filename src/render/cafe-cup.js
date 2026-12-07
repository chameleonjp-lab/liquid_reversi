"use strict";

const CafeCup = (() => {
  const home = document.getElementById("cafeEmblemCanvas").getContext("2d");
  const result = document.getElementById("cafeResultCup").getContext("2d");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const coffeeColors = [[251,245,234], [153,94,50], [18,9,4]];
  const matchaColors = [[251,247,236], [116,162,93], [28,79,42]];
  const size = 76;
  const marble = document.createElement("canvas");
  marble.width = marble.height = size;
  const surface = marble.getContext("2d");
  const pixels = surface.createImageData(size, size);
  const polar = new Float32Array(size * size * 3);
  let shell, liquid, lastHomeFrame = -1;
  let resultSource, resultTime, resultRatio;
  let lastTick = performance.now(), elapsed = 0;

  // Compact layouts change the CSS size. Keep the bitmap at two pixels per
  // displayed pixel, even when the panel is changing size.
  const observesSize = typeof ResizeObserver === "function";
  function fitBitmap(canvas, cssWidth = parseFloat(getComputedStyle(canvas).width)) {
    const width = Math.round(cssWidth * 2);
    if (!width || (width === canvas.width && width === canvas.height)) return false;
    canvas.width = canvas.height = width;
    return true;
  }
  function resizeCup(canvas, cssWidth) {
    if (session.lowGraphics || !fitBitmap(canvas, cssWidth)) return;
    if (canvas === home.canvas) {
      lastHomeFrame = -1;
      renderHome();
    } else if (resultSource) {
      drawCup(result, resultTime, resultRatio, resultSource);
    }
  }
  if (observesSize) {
    const observer = new ResizeObserver(entries => {
      for (const entry of entries) resizeCup(entry.target, entry.contentRect.width);
    });
    observer.observe(home.canvas);
    observer.observe(result.canvas);
  } else {
    window.addEventListener("resize", () => {
      resizeCup(home.canvas);
      resizeCup(result.canvas);
    });
  }

  // Store the stationary polar coordinates once. Only the liquid moves.
  for (let i = 0; i < size * size; i++) {
    const x = (i % size) * 2 / (size - 1) - 1;
    const y = Math.floor(i / size) * 2 / (size - 1) - 1;
    const r = Math.hypot(x, y);
    const a = Math.atan2(y, x) + r * 5.4;
    polar[i * 3] = Math.cos(a) * r;
    polar[i * 3 + 1] = Math.sin(a) * r;
    polar[i * 3 + 2] = 1 - Math.max(0, (r - .62) / .38) * .24;
    pixels.data[i * 4 + 3] = 255;
  }

  function drawHomeMarble(time, ratio) {
    const [milk, latte, coffee] = CafeTheme.isMatcha() ? matchaColors : coffeeColors;
    const cos = Math.cos(time * .75), sin = Math.sin(time * .75);
    for (let i = 0; i < size * size; i++) {
      const x = polar[i * 3], y = polar[i * 3 + 1];
      const sx = x * cos + y * sin, sy = y * cos - x * sin;
      const warp = Math.sin(sx * 3.6 + time * .85 + Math.cos(sy * 2.7 - time * .7) * 1.4);
      const ribbon = Math.sin(sy * 5.8 + warp * 2.4 - time * .95);
      const mix = Math.max(0, Math.min(1, ratio + .43 * ribbon));
      const from = mix < .5 ? milk : latte, to = mix < .5 ? latte : coffee;
      const weight = mix < .5 ? mix * 2 : mix * 2 - 1;
      const shade = polar[i * 3 + 2];
      for (let ch = 0; ch < 3; ch++) {
        pixels.data[i * 4 + ch] = (from[ch] + (to[ch] - from[ch]) * weight) * shade;
      }
    }
    surface.putImageData(pixels, 0, 0);
  }

  function drawPorcelainCupShell(ctx, W, H) {
    const cx = W * 0.485;
    const cy = H * 0.50;
    const saucerR = W * 0.445;
    const cupR = W * 0.360;
    const dishR = saucerR * 0.945;
    const wallThick = W * 0.032;
    const innerRimR = cupR - wallThick;
    const liqR = innerRimR - W * 0.014;
    const liqCx = cx + W * 0.004;
    const liqCy = cy + W * 0.006;
    // --- 1. テーブル接地影 ---
    ctx.save();
    const tableShadow = ctx.createRadialGradient(
      cx + W * 0.032, cy + W * 0.046, saucerR * 0.5,
      cx + W * 0.032, cy + W * 0.046, saucerR * 1.14
    );
    tableShadow.addColorStop(0.0, 'rgba(0, 0, 0, 0.62)');
    tableShadow.addColorStop(0.5, 'rgba(0, 0, 0, 0.28)');
    tableShadow.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
    ctx.fillStyle = tableShadow;
    ctx.beginPath();
    ctx.arc(cx + W * 0.032, cy + W * 0.046, saucerR * 1.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // --- 2. ソーサー外縁 ---
    const saucerGrad = ctx.createLinearGradient(
      cx - saucerR * 0.7, cy - saucerR * 0.7,
      cx + saucerR * 0.7, cy + saucerR * 0.7
    );
    saucerGrad.addColorStop(0.0, '#ffffff');
    saucerGrad.addColorStop(0.28, '#f7f2ea');
    saucerGrad.addColorStop(0.72, '#d6c8b7');
    saucerGrad.addColorStop(1.0, '#a69279');
    ctx.fillStyle = saucerGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, saucerR, 0, Math.PI * 2);
    ctx.fill();
    // --- 3. ソーサー凹み（逆勾配ディッシュ） ---
    const dishGrad = ctx.createLinearGradient(
      cx - dishR * 0.7, cy - dishR * 0.7,
      cx + dishR * 0.7, cy + dishR * 0.7
    );
    dishGrad.addColorStop(0.0, '#cbbba4');
    dishGrad.addColorStop(0.40, '#ded3c2');
    dishGrad.addColorStop(0.80, '#f2ece2');
    dishGrad.addColorStop(1.0, '#faf5ec');
    ctx.fillStyle = dishGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, dishR, 0, Math.PI * 2);
    ctx.fill();
    // ソーサー中央の受け溝
    ctx.strokeStyle = 'rgba(160, 140, 120, 0.35)';
    ctx.lineWidth = Math.max(1.0, W * 0.004);
    ctx.beginPath();
    ctx.arc(cx, cy, cupR * 1.09, 0, Math.PI * 2);
    ctx.stroke();
    // --- 4. カップ＆取っ手のキャストシャドウ（ソーサー円内クリップ） ---
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, saucerR * 0.96, 0, Math.PI * 2);
    ctx.clip();
    // カップ本体の影
    const cupShadow = ctx.createRadialGradient(
      cx + W * 0.036, cy + W * 0.044, cupR * 0.65,
      cx + W * 0.036, cy + W * 0.044, cupR * 1.16
    );
    cupShadow.addColorStop(0.0, 'rgba(40, 25, 15, 0.45)');
    cupShadow.addColorStop(0.7, 'rgba(40, 25, 15, 0.20)');
    cupShadow.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
    ctx.fillStyle = cupShadow;
    ctx.beginPath();
    ctx.arc(cx + W * 0.036, cy + W * 0.044, cupR * 1.16, 0, Math.PI * 2);
    ctx.fill();
    // 取っ手の影
    ctx.fillStyle = 'rgba(40, 25, 15, 0.26)';
    ctx.beginPath();
    ctx.ellipse(cx + cupR * 1.04, cy + W * 0.036, cupR * 0.32, cupR * 0.16, 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // --- 5. 立体アーチ取っ手 ---
    const hx0 = cx + cupR * 0.88;
    const hx1 = cx + cupR * 1.29;
    const hH = cupR * 0.135;
    const handleGrad = ctx.createLinearGradient(hx0, cy - hH, hx0, cy + hH);
    handleGrad.addColorStop(0.0, '#ffffff');
    handleGrad.addColorStop(0.35, '#efe7db');
    handleGrad.addColorStop(0.75, '#c7b6a0');
    handleGrad.addColorStop(1.0, '#9a856c');
    ctx.save();
    ctx.fillStyle = handleGrad;
    ctx.beginPath();
    ctx.moveTo(hx0, cy - hH);
    ctx.bezierCurveTo(hx1, cy - hH * 0.85, hx1, cy + hH * 0.85, hx0, cy + hH);
    ctx.bezierCurveTo(hx1 - W * 0.024, cy + hH * 0.45, hx1 - W * 0.024, cy - hH * 0.45, hx0, cy - hH);
    ctx.closePath();
    ctx.fill();
    // 取っ手尾根の白ハイライト
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = Math.max(1.0, W * 0.0035);
    ctx.beginPath();
    ctx.moveTo(hx0 + W * 0.01, cy - hH * 0.75);
    ctx.bezierCurveTo(hx1 - W * 0.008, cy - hH * 0.55, hx1 - W * 0.008, cy, hx0 + W * 0.03, cy);
    ctx.stroke();
    ctx.restore();
    // --- 6. カップ外壁厚み＆リム ---
    // 外壁の張り出し
    const wallGrad = ctx.createLinearGradient(cx, cy, cx + W * 0.008, cy + W * 0.011);
    wallGrad.addColorStop(0.0, '#9a856e');
    wallGrad.addColorStop(1.0, '#6e5a45');
    ctx.fillStyle = wallGrad;
    ctx.beginPath();
    ctx.arc(cx + W * 0.008, cy + W * 0.011, cupR, 0, Math.PI * 2);
    ctx.fill();
    // 本体リム
    const rimGrad = ctx.createLinearGradient(
      cx - cupR * 0.7, cy - cupR * 0.7,
      cx + cupR * 0.7, cy + cupR * 0.7
    );
    rimGrad.addColorStop(0.0, '#ffffff');
    rimGrad.addColorStop(0.32, '#faf6ef');
    rimGrad.addColorStop(0.70, '#dfd2c0');
    rimGrad.addColorStop(1.0, '#b8a690');
    ctx.fillStyle = rimGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, cupR, 0, Math.PI * 2);
    ctx.fill();
    // リム左上の陶器艶ハイライト
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.lineWidth = Math.max(1.0, W * 0.004);
    ctx.beginPath();
    ctx.arc(cx, cy, cupR - ctx.lineWidth * 0.5, Math.PI * 0.92, Math.PI * 1.62);
    ctx.stroke();
    // --- 7. 内壁の深さ（インナーリム逆勾配） ---
    const innerWallGrad = ctx.createLinearGradient(
      cx - innerRimR * 0.7, cy - innerRimR * 0.7,
      cx + innerRimR * 0.7, cy + innerRimR * 0.7
    );
    innerWallGrad.addColorStop(0.0, '#9e886f');
    innerWallGrad.addColorStop(0.40, '#baa790');
    innerWallGrad.addColorStop(0.80, '#ded4c4');
    innerWallGrad.addColorStop(1.0, '#f0e7d9');
    ctx.fillStyle = innerWallGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, innerRimR, 0, Math.PI * 2);
    ctx.fill();
    return { liqCx, liqCy, liqR };
  }

  function drawCup(ctx, time, ratio, source) {
    if (!shell) {
      shell = document.createElement("canvas");
      shell.width = shell.height = 484;
      liquid = drawPorcelainCupShell(shell.getContext("2d"), shell.width, shell.height);
    }
    const {liqCx: cx, liqCy: cy, liqR: r} = liquid;
    ctx.save();
    ctx.scale(ctx.canvas.width / shell.width, ctx.canvas.height / shell.height);
    ctx.clearRect(0, 0, shell.width, shell.height);
    ctx.drawImage(shell, 0, 0);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.translate(cx, cy);
    ctx.save();
    let span = r;
    if (ctx === home) {
      const scale = 1 + Math.sin(time * 1.4) * .015;
      ctx.translate(Math.sin(time * .9) * r * .02, Math.cos(time * .8) * r * .02);
      ctx.rotate(Math.sin(time * .55) * .06);
      ctx.scale(scale, 2 - scale);
      span *= 1.06;
    }
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, -span, -span, span * 2, span * 2);
    ctx.restore();

    const shade = ctx.createRadialGradient(r * .14, r * .16, r * .4, 0, 0, r);
    shade.addColorStop(0, "rgba(0,0,0,0)");
    shade.addColorStop(.7, "rgba(16,8,3,.18)");
    shade.addColorStop(1, "rgba(12,5,2,.58)");
    ctx.fillStyle = shade;
    ctx.fillRect(-r, -r, r * 2, r * 2);
    for (let i = 0; i < 2; i++) {
      const phase = (time * .45 + i * .5) % 1;
      const x = Math.sin(time * 1.2 + i * 2) * r * .15;
      const y = -phase * r * .55;
      const steam = ctx.createRadialGradient(x, y, 0, x, y, r * (.35 + phase * .35));
      steam.addColorStop(0, "rgba(255,250,245," + Math.sin(phase * Math.PI) * .1 + ")");
      steam.addColorStop(1, "rgba(255,250,245,0)");
      ctx.fillStyle = steam;
      ctx.fillRect(-r, -r, r * 2, r * 2);
    }
    ctx.lineWidth = Math.max(1, r * .035);
    ctx.strokeStyle = ratio > .72 ? "rgba(196,138,82,.46)" : "rgba(255,250,242,.56)";
    ctx.beginPath();
    ctx.arc(0, 0, r - ctx.lineWidth / 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  function renderHome() {
    if (!observesSize && fitBitmap(home.canvas)) lastHomeFrame = -1;
    const time = motionTime();
    const frame = Math.floor(time * 30);
    if (frame === lastHomeFrame) return;
    lastHomeFrame = frame;
    const ratio = .5 + .48 * (.65 * Math.sin(time * .55) + .35 * Math.cos(time * .38 + .8));
    drawHomeMarble(time, ratio);
    drawCup(home, time, ratio, marble);
  }

  function renderResult(time, ratio, source) {
    if (!observesSize) fitBitmap(result.canvas);
    resultTime = time;
    resultRatio = ratio;
    resultSource = source;
    drawCup(result, resultTime, ratio, source);
  }

  function motionTime() {
    const now = performance.now();
    // A resumed tab or a change in motion preference must not jump the swirl.
    const delta = Math.max(0, Math.min(now - lastTick, 100)) / 1000;
    elapsed += delta * (reducedMotion.matches ? .4 : 1);
    lastTick = now;
    return elapsed;
  }

  return {renderHome, renderResult, motionTime};
})();
