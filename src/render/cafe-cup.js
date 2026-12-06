"use strict";

const CafeCup = (function () {
  const size = 242;
  const coffeeX = 112;
  const coffeeY = 105;
  const radiusX = 65;
  const radiusY = 51;
  const tau = Math.PI * 2;
  const home = document.getElementById("cafeEmblemCanvas").getContext("2d");
  const result = document.getElementById("cafeResultCup").getContext("2d");
  const ceramic = document.createElement("canvas");
  ceramic.width = ceramic.height = size * 2;
  const texture = document.createElement("canvas");
  texture.width = texture.height = 88;
  const surface = texture.getContext("2d");
  const pixels = surface.createImageData(texture.width, texture.height);
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const blendStops = [1, 0.72, 0.45, 0.04, 1];

  let ceramicDrawn = false;
  let lastTextureFrame = -1;
  let lastTextureRatio = -1;

  function ellipse(ctx, x, y, rx, ry) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, tau);
  }

  function glaze(ctx, x, y, rx, ry, colors, reverse = false) {
    const gradient = ctx.createLinearGradient(x - rx * 0.6, y - ry, x + rx * 0.65, y + ry);
    colors.forEach((color, i) => gradient.addColorStop(i / (colors.length - 1), color));
    ellipse(ctx, x, y, rx, ry);
    ctx.fillStyle = gradient;
    ctx.fill();
    if (reverse) {
      ctx.strokeStyle = "#fff4df";
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  }

  function drawCeramic() {
    const ctx = ceramic.getContext("2d");
    ctx.scale(2, 2);
    ctx.save();
    ctx.translate(124, 169);
    ctx.scale(1, 0.40);
    const ambient = ctx.createRadialGradient(0, 0, 31, 0, 0, 115);
    ambient.addColorStop(0, "rgba(11,5,2,.64)");
    ambient.addColorStop(1, "rgba(11,5,2,0)");
    ctx.fillStyle = ambient;
    ctx.fillRect(-115, -115, 230, 230);
    ctx.restore();

    glaze(ctx, 116, 146, 111, 62, ["#a68166", "#e3c9ad", "#75513e"], true);
    glaze(ctx, 116, 143, 109, 60, ["#f8ead4", "#d4b69a", "#ead4b8"]);
    glaze(ctx, 116, 142, 91, 48, ["#775a46", "#c4a48a", "#fff0d9"]);
    ctx.save();
    ctx.translate(128, 152);
    ctx.scale(1, 0.47);
    const shadow = ctx.createRadialGradient(0, 0, 28, 0, 0, 84);
    shadow.addColorStop(0, "rgba(43,20,9,.84)");
    shadow.addColorStop(1, "rgba(43,20,9,0)");
    ctx.fillStyle = shadow;
    ctx.fillRect(-84, -84, 168, 168);
    ctx.restore();

    const handle = ctx.createLinearGradient(175, 92, 216, 146);
    handle.addColorStop(0, "#fff3df");
    handle.addColorStop(0.45, "#e1c8ad");
    handle.addColorStop(1, "#997458");
    ctx.beginPath();
    ctx.moveTo(171, 108);
    ctx.bezierCurveTo(214, 77, 239, 98, 217, 124);
    ctx.bezierCurveTo(207, 136, 188, 142, 171, 146);
    ctx.lineWidth = 14;
    ctx.lineCap = "round";
    ctx.strokeStyle = "#6d4a36";
    ctx.stroke();
    ctx.lineWidth = 11;
    ctx.strokeStyle = handle;
    ctx.stroke();

    const body = ctx.createLinearGradient(39, 111, 184, 163);
    body.addColorStop(0, "#98765f");
    body.addColorStop(0.26, "#f7e6ca");
    body.addColorStop(0.61, "#d5b798");
    body.addColorStop(1, "#876048");
    ctx.beginPath();
    ctx.moveTo(38, 100);
    ctx.bezierCurveTo(40, 148, 52, 176, 106, 183);
    ctx.bezierCurveTo(155, 182, 181, 153, 186, 100);
    ctx.closePath();
    ctx.fillStyle = body;
    ctx.fill();
    glaze(ctx, coffeeX, 101, 74, 59, ["#fff8eb", "#f6e3c9", "#ad896d"], true);
    glaze(ctx, coffeeX, 103, 69, 54, ["#634331", "#a9856b", "#f1d8ba"]);
  }

  function smooth(t) {
    return t * t * (3 - 2 * t);
  }

  function hash(x, y) {
    const n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
    return (Math.imul(n ^ (n >>> 13), 1274126177) >>> 0) / 4294967295;
  }

  function noise(x, y) {
    const i = Math.floor(x), j = Math.floor(y);
    const u = smooth(x - i), v = smooth(y - j);
    const aa = hash(i, j), ab = hash(i + 1, j);
    const ba = hash(i, j + 1), bb = hash(i + 1, j + 1);
    const a = aa + (ab - aa) * u;
    const b = ba + (bb - ba) * u;
    return a + (b - a) * v;
  }

  function updateMarble(time, ratio) {
    const frame = Math.floor(time * 22);
    if (frame === lastTextureFrame && Math.abs(lastTextureRatio - ratio) < 0.002) return;
    lastTextureFrame = frame;
    lastTextureRatio = ratio;
    const phase = time * tau / 16;
    const flowX = Math.sin(phase) * 0.82;
    const flowY = Math.cos(phase) * 0.72;
    const w = texture.width;
    const dark = [27, 12, 6];
    const caramel = [158, 89, 43];
    const milk = [252, 236, 207];
    const contrast = Math.min(1, 4 * ratio * (1 - ratio));
    for (let y = 0; y < w; y++) {
      for (let x = 0; x < w; x++) {
        const u = x / w * 3.5;
        const v = y / w * 3.5;
        const a = noise(u + flowX, v + flowY);
        const b = noise(u - flowY + a * 2.8, v + flowX - a * 2.0);
        const c = noise((u + b * 1.7) * 2, (v - a * 0.8) * 2);
        const mix = Math.max(0, Math.min(1, 1 - ratio + (a * .45 + b * .40 + c * .15 - .5) * contrast * 3.4));
        const from = mix < .5 ? dark : caramel;
        const to = mix < .5 ? caramel : milk;
        const factor = smooth(mix < .5 ? mix * 2 : (mix - .5) * 2);
        const i = (w * y + x) * 4;
        for (let ch = 0; ch < 3; ch++) pixels.data[i + ch] = from[ch] + (to[ch] - from[ch]) * factor;
        pixels.data[i + 3] = 255;
      }
    }
    surface.putImageData(pixels, 0, 0);
  }

  function drawCup(ctx, time, ratio, board, centerX, centerY, crop) {
    if (!ctx) return;
    if (!ceramicDrawn) {
      drawCeramic();
      ceramicDrawn = true;
    }
    if (!reducedMotion.matches) time %= 16;
    else time = 0;
    updateMarble(time, ratio);
    ctx.save();
    ctx.scale(ctx.canvas.width / size, ctx.canvas.height / size);
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(ceramic, 0, 0, size, size);

    ctx.save();
    ellipse(ctx, coffeeX, coffeeY, radiusX, radiusY);
    ctx.clip();
    ctx.drawImage(texture, coffeeX - radiusX, coffeeY - radiusY, radiusX * 2, radiusY * 2);
    if (board && crop > 1) {
      ctx.save();
      ctx.translate(coffeeX, coffeeY);
      ctx.rotate(Math.sin(time * tau / 16) * .040);
      ctx.globalAlpha = .52;
      ctx.drawImage(board, centerX - crop / 2, centerY - crop / 2, crop, crop,
        -radiusX * 1.15, -radiusY * 1.15, radiusX * 2.3, radiusY * 2.3);
      ctx.restore();
    }
    ctx.translate(coffeeX, coffeeY);
    ctx.scale(1, radiusY / radiusX);
    const rim = ctx.createRadialGradient(0, 0, 38, 0, 0, radiusX);
    rim.addColorStop(0, "rgba(28,10,3,0)");
    rim.addColorStop(.78, "rgba(32,11,4,.13)");
    rim.addColorStop(.94, "rgba(199,134,76,.48)");
    rim.addColorStop(1, "rgba(37,14,5,.86)");
    ctx.fillStyle = rim;
    ctx.fillRect(-radiusX, -radiusX, radiusX * 2, radiusX * 2);
    for (let i = 0; i < 45; i++) {
      const angle = i * 2.4;
      const r = 56 + hash(i, 3) * 7;
      ellipse(ctx, Math.cos(angle) * r, Math.sin(angle) * r, .35 + hash(i, 7), .6);
      ctx.fillStyle = i % 2 ? "rgba(255,211,156,.27)" : "rgba(40,17,7,.28)";
      ctx.fill();
    }
    ctx.restore();

    const steam = ctx.createLinearGradient(0, 14, 0, 107);
    steam.addColorStop(0, "rgba(255,246,229,0)");
    steam.addColorStop(.48, "rgba(255,246,229,.24)");
    steam.addColorStop(1, "rgba(255,246,229,0)");
    ctx.strokeStyle = steam;
    ctx.lineCap = "round";
    for (let i = 0; i < 3; i++) {
      const x = 86 + i * 25;
      const drift = Math.sin(time * tau / 4 + i * 1.8) * 12;
      ctx.lineWidth = 5 - i;
      ctx.beginPath();
      ctx.moveTo(x, 107);
      ctx.bezierCurveTo(x + 27 - drift, 77, x - 29 + drift, 57, x + drift, 14 + i * 7);
      ctx.stroke();
    }
    ctx.restore();
  }

  function renderHome() {
    const time = HomeFluid.getHomeTimeSec() % 16;
    const step = time / 4;
    const i = Math.floor(step);
    const ratio = blendStops[i] + (blendStops[i + 1] - blendStops[i]) * smooth(step - i);
    drawCup(home, time, reducedMotion.matches ? 0.45 : ratio);
  }

  return {
    renderHome,
    renderResult: (time, ratio, board, x, y, crop) => drawCup(result, time, ratio, board, x, y, crop),
  };
})();
