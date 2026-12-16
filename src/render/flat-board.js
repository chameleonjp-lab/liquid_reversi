"use strict";

const FlatBoard = (() => {
  const boardArea = document.getElementById("boardArea");
  const resultWindow = document.getElementById("resultBoardWindow");
  const background = {ink: "#06130d", cafe: "#1b100b", matcha: "#122e17"};
  const palette = {
    ink: {dark: [19, 24, 29], light: [244, 247, 249], mixed: [144, 155, 165], whiteLabelAbove: .64},
    cafe: {dark: [56, 27, 14], light: [255, 241, 215], mixed: [177, 118, 74], whiteLabelAbove: .57},
    matcha: {dark: [28,79,42], light: [251,247,236], mixed: [116,162,93], whiteLabelAbove: .5},
  };
  let canvas, context, frame, hover = -1;

  function init(container) {
    canvas ??= document.createElement("canvas");
    context ??= canvas.getContext("2d", {alpha: false});
    if (!context) return false;
    if (canvas.parentElement !== container) container.replaceChildren(canvas);
    return true;
  }

  function solid(color) {
    return "rgb(" + color.join(",") + ")";
  }

  function blend(ratio, colors) {
    const [from, to] = ratio <= .5 ? [colors.light, colors.mixed] : [colors.mixed, colors.dark];
    const weight = ratio <= .5 ? ratio * 2 : ratio * 2 - 1;
    return solid(from.map((value, channel) => Math.round(value + (to[channel] - value) * weight)));
  }

  function disk(ctx, x, y, radius, color) {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, 2 * Math.PI);
    ctx.fillStyle = color;
    ctx.fill();
  }

  function ratioBar(ctx, x, y, width, height, ratio, colors) {
    ctx.fillStyle = solid(colors.light);
    ctx.fillRect(x, y, width, height);
    ctx.fillStyle = solid(colors.dark);
    ctx.fillRect(x, y, width * ratio, height);
  }

  function drawCup(id, ratio) {
    const cup = document.getElementById(id);
    const ctx = cup.getContext("2d");
    const scale = cup.width;
    const colors = palette[session.themeMode];
    ctx.clearRect(0, 0, cup.width, cup.height);
    ctx.save();
    ctx.scale(scale, cup.height);
    ctx.translate(.46, .5);
    disk(ctx, 0, 0, .445, "#dcd0bf");
    ctx.strokeStyle = "#fff4e5";
    ctx.lineWidth = .055;
    ctx.strokeRect(.32, -.085, .17, .17);
    disk(ctx, 0, 0, .36, "#fff4e5");
    disk(ctx, 0, 0, .298, blend(ratio, colors));
    if (ratio > 0 && ratio < 1) {
      ctx.fillStyle = "#fff4e5";
      ctx.fillRect(-.225, -.042, .45, .084);
      ratioBar(ctx, -.212, -.029, .424, .058, ratio, colors);
    }
    ctx.restore();
  }

  function drawHome() {
    if (CafeTheme.isDrink()) {
      drawCup("cafeEmblemCanvas", .5);
      return;
    }
    const emblem = document.getElementById("emblemCanvas");
    const ctx = emblem.getContext("2d");
    const colors = palette.ink;
    ctx.clearRect(0, 0, emblem.width, emblem.height);
    ctx.save();
    ctx.scale(emblem.width / 104, emblem.height / 56);
    disk(ctx, 23, 28, 18, "#627369");
    disk(ctx, 23, 28, 16, solid(colors.dark));
    disk(ctx, 81, 28, 16, solid(colors.light));
    disk(ctx, 52, 28, 21, solid(colors.mixed));
    ratioBar(ctx, 41, 26, 22, 4, .5, colors);
    ctx.restore();
  }

  function fit(width, height, topDown) {
    const tilt = topDown ? 1 : .78;
    const size = Math.max(0, Math.min(width - 24, (height - 16) / (topDown ? 1 : .85)));
    const depth = topDown ? 0 : size * .07;
    return {x: (width - size) / 2, y: (height - size * tilt - depth) / 2, size, tilt, depth};
  }

  function placement(rect) {
    if (session.gameState === STATE.GAMEOVER) {
      const area = resultWindow?.getBoundingClientRect();
      if (!area?.width || !area.height) return fit(rect.width, Math.max(1, rect.height - 64), true);
      const layout = fit(area.width, area.height, true);
      layout.x += area.left - rect.left;
      layout.y += area.top - rect.top;
      return layout;
    }
    const area = boardArea.getBoundingClientRect();
    const layout = fit(area.width, area.height, session.isTopDownView);
    layout.x += area.left - rect.left;
    layout.y += area.top - rect.top;
    return layout;
  }

  function drawBoard(ctx, layout, showPercentages, hovered = -1) {
    if (layout.size < 1) return;
    const size = session.boardSize;
    const colors = palette[session.themeMode];
    const step = layout.size / size;
    ctx.save();
    ctx.translate(layout.x, layout.y);
    ctx.scale(1, layout.tilt);
    if (layout.depth) {
      ctx.fillStyle = CafeTheme.isMatcha() ? "#2b180d" : CafeTheme.isDrink() ? "#dcd0bf" : "#145239";
      ctx.fillRect(0, layout.size, layout.size, layout.depth / layout.tilt);
    }

    const matcha = CafeTheme.isMatcha();
    ctx.fillStyle = matcha ? "#4a2e1b" : "#176641";
    ctx.fillRect(0, 0, layout.size, layout.size);
    if (matcha) {
      ctx.fillStyle = "#412716";
      for (let r=0; r<size; r++) for (let c=(r+1)%2; c<size; c+=2)
        ctx.fillRect(c*step, r*step, step, step);
    }
    ctx.lineWidth = Math.max(1, .025 * step);
    ctx.strokeStyle = matcha ? "#2a170c" : "#0a3925";
    ctx.beginPath();
    for (let i = 1; i < size; i++) {
      const edge = i * step;
      ctx.moveTo(edge, 0);
      ctx.lineTo(edge, layout.size);
      ctx.moveTo(0, edge);
      ctx.lineTo(layout.size, edge);
    }
    ctx.stroke();
    ctx.strokeRect(0, 0, layout.size, layout.size);
    ctx.font = "700 " + .28 * step + "px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = .035 * step;
    for (let i = 0; i < size * size; i++) {
      const x = (i % size + .5) * step;
      const y = (Math.floor(i / size) + .5) * step;
      const ratio = session.board[i];
      if (ratio < 0) {
        if (i === hovered) {
          ctx.strokeStyle = "#d0f3dd";
          ctx.beginPath();
          ctx.arc(x, y, .3 * step, 0, 2 * Math.PI);
          ctx.stroke();
        } else {
          disk(ctx, x, y, .035 * step, "#5ea483");
        }
        continue;
      }

      disk(ctx, x, y, .5 * step, blend(ratio, colors));
      if (!showPercentages) continue;

      const mixed = ratio > 0 && ratio < 1;
      if (mixed) {
        ctx.fillStyle = solid(colors.light);
        ctx.fillRect(x - .265 * step, y + .087 * step, .53 * step, .1 * step);
        ratioBar(ctx, x - .25 * step, y + .10 * step, .5 * step, .074 * step, ratio, colors);
      }
      const labelY = mixed ? y - .1 * step : y;
      if (matcha) {
        const dark = ratio >= .5;
        ctx.fillStyle = dark ? "rgba(23,59,33,.88)" : "rgba(243,239,230,.90)";
        ctx.fillRect(x-step*.32,labelY-step*.15,step*.64,step*.30);
        ctx.fillStyle = dark ? "#fbf7ec" : "#173b21";
      } else {
        ctx.fillStyle = ratio > colors.whiteLabelAbove ? "#fff" : "#000";
      }
      ctx.fillText(GameUI.formatCellPercentage?.(ratio) ?? (Math.round(ratio * 100) + "%"), x, labelY, .65 * step);
    }
    ctx.restore();
  }

  function invalidate() {
    if (!session.lowGraphics || session.homeActive || !canvas?.isConnected || frame !== undefined) return;
    frame = requestAnimationFrame(() => {
      frame = undefined;
      if (!session.lowGraphics || session.homeActive || !canvas.isConnected) return;
      if (CafeTheme.resultVisible()) {
        drawCup("cafeResultCup", BoardRules.computeBoardStats(session.board, session.boardSize).blackPct / 100);
        return;
      }
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(1, Math.round(rect.width)), height = Math.max(1, Math.round(rect.height));
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;

      context.fillStyle = background[session.themeMode];
      context.fillRect(0, 0, width, height);
      const showPercentages = session.showPercentages &&
        (session.gameState !== STATE.GAMEOVER || Results.isReviewingBoard());
      drawBoard(context, placement(rect), showPercentages, hover);
    });
  }

  function cellAtPointer(event) {
    if (!canvas?.isConnected) return -1;
    const rect = canvas.getBoundingClientRect();
    const layout = placement(rect);
    if (layout.size <= 0) return -1;
    const n = session.boardSize;
    const col = Math.floor((event.clientX - rect.left - layout.x) / layout.size * n);
    const row = Math.floor((event.clientY - rect.top - layout.y) / (layout.size * layout.tilt) * n);
    return row >= 0 && row < n && col >= 0 && col < n ? row * n + col : -1;
  }

  function setHover(cell) {
    if (hover === cell) return;
    hover = cell;
    invalidate();
  }

  function capture(context, width, top) {
    const layout = fit(width, width, session.isTopDownView);
    layout.y += top;
    context.fillStyle = background[session.themeMode];
    context.fillRect(0, top, width, width);
    drawBoard(context, layout, false);
    return true;
  }

  return {init, cellAtPointer, setHover, invalidate, drawHome, capture};
})();
