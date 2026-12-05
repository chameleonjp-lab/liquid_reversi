"use strict";

const HomeEmblem = (function () {
  // =========================================================
  // Home Title Emblem: Orbiting Black & White Liquid Spheres
  // Orbits -> Merges into 1 glossy Gray sphere -> Separates back to B&W endlessly
  // =========================================================
  var emblemCanvas = document.getElementById("emblemCanvas");
  var emblemCtx = emblemCanvas ? emblemCanvas.getContext("2d") : null;
  var emblemW = emblemCanvas ? emblemCanvas.width : 104;
  var emblemH = emblemCanvas ? emblemCanvas.height : 56;
  var emblemImgData = (emblemCtx && emblemCtx.createImageData) ? emblemCtx.createImageData(emblemW, emblemH) : null;

  function renderHomeEmblem() {
    if (!session.homeActive || !emblemCtx || !emblemImgData) return;
    var t = HomeFluid.getHomeTimeSec();
    var data = emblemImgData.data;
    var W = emblemW;
    var H = emblemH;
    var invH = 1.0 / H;
    var aspect = W * invH;

    // Continuous orbital rotation + smooth merge/separate cycle
    var angle = t * 1.75;
    var rawWave = 0.5 - 0.5 * Math.cos(t * 1.15); // 0 (separated) -> 1 (merged) -> 0
    // Smooth dwell at merged gray & separated B&W
    var merge = rawWave * rawWave * (3.0 - 2.0 * rawWave);
    var sep = (1.0 - merge) * 0.42;

    var ox = Math.cos(angle) * sep;
    var oy = Math.sin(angle) * sep * 0.42;
    var x1 = aspect * 0.5 + ox;
    var y1 = 0.5 + oy;
    var x2 = aspect * 0.5 - ox;
    var y2 = 0.5 - oy;

    // Volume-conserving radius (grows slightly when fused into one gray orb)
    var R = 0.44 * (1.0 - 0.08 * merge);
    var R2 = R * R;
    var invR2 = 1.0 / R2;

    // Color melt: pure Black (0.04) & pure White (0.96) -> unified Gray (0.50) -> back to B&W
    var c1 = 0.04 + merge * 0.46;
    var c2 = 0.96 - merge * 0.46;

    var T = 0.34;
    var idx = 0;

    for (var py = 0; py < H; py++) {
      var ny = (py + 0.5) * invH;
      var dy1 = ny - y1;
      var dy2 = ny - y2;
      var dy1_2 = dy1 * dy1;
      var dy2_2 = dy2 * dy2;

      for (var px = 0; px < W; px++) {
        var nx = (px + 0.5) * invH;
        var dx1 = nx - x1;
        var dx2 = nx - x2;
        var d1_2 = dx1 * dx1 + dy1_2;
        var d2_2 = dx2 * dx2 + dy2_2;

        var w1 = 0.0, w2 = 0.0;
        var gx = 0.0, gy = 0.0;

        if (d1_2 < R2) {
          var q1 = 1.0 - d1_2 * invR2;
          w1 = q1 * q1;
          var dw1 = -4.0 * q1 * invR2;
          gx += dx1 * dw1;
          gy += dy1 * dw1;
        }
        if (d2_2 < R2) {
          var q2 = 1.0 - d2_2 * invR2;
          w2 = q2 * q2;
          var dw2 = -4.0 * q2 * invR2;
          gx += dx2 * dw2;
          gy += dy2 * dw2;
        }

        var field = w1 + w2;
        if (field <= T - 0.05) {
          data[idx] = 0;
          data[idx + 1] = 0;
          data[idx + 2] = 0;
          data[idx + 3] = 0;
          idx += 4;
          continue;
        }

        // Smooth anti-aliased edge
        var aa = (field - (T - 0.05)) * 10.0;
        if (aa > 1.0) aa = 1.0;

        // Weighted liquid color mixing across the metaball bridge
        var tone = (w1 * c1 + w2 * c2) / (field + 1e-6);

        // Analytic 3D liquid dome normal
        var edge = (field - T) * 1.4;
        if (edge < 0.0) edge = 0.0;
        else if (edge > 1.0) edge = 1.0;
        var steep = 0.58 * (1.0 - edge * 0.72);
        var nxN = -gx * steep;
        var nyN = -gy * steep;
        var nzN = 1.0;
        var invLen = 1.0 / Math.sqrt(nxN * nxN + nyN * nyN + nzN * nzN);
        nxN *= invLen;
        nyN *= invLen;
        nzN *= invLen;

        // Studio softbox lighting + crisp specular + Fresnel rim
        var diff = nxN * -0.45 + nyN * -0.52 + nzN * 0.72;
        if (diff < 0.0) diff = 0.0;
        var hDot = nxN * -0.26 + nyN * -0.32 + nzN * 0.91;
        var spec = hDot > 0.0 ? Math.pow(hDot, 26.0) : 0.0;
        var fres = Math.pow(1.0 - nzN, 2.4);

        var base = tone * (0.42 + diff * 0.68);
        var rCol = base + spec * 0.88 + fres * 0.16;
        var gCol = base + spec * 0.92 + fres * 0.24;
        var bCol = base + spec * 0.90 + fres * 0.20;

        data[idx]     = rCol >= 1.0 ? 255 : (rCol <= 0.0 ? 0 : (rCol * 255) | 0);
        data[idx + 1] = gCol >= 1.0 ? 255 : (gCol <= 0.0 ? 0 : (gCol * 255) | 0);
        data[idx + 2] = bCol >= 1.0 ? 255 : (bCol <= 0.0 ? 0 : (bCol * 255) | 0);
        data[idx + 3] = (aa * 255) | 0;
        idx += 4;
      }
    }
    emblemCtx.putImageData(emblemImgData, 0, 0);
  }

  return {
    renderHomeEmblem
  };
})();
