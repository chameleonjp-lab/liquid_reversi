"use strict";

const FlatBoard = (() => {
  const boardArea = document.getElementById("boardArea");
  const resultPanel = document.querySelector("#resultModal .modal-box");
  const background = {ink: "#06130d", cafe: "#1b100b"};
  const palette = {
    ink: {dark: [19, 24, 29], light: [244, 247, 249], mixed: [144, 155, 165]},
    cafe: {dark: [56, 27, 14], light: [255, 241, 215], mixed: [177, 118, 74]},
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
    const colors = palette.cafe;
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
    if (session.themeMode === "cafe") {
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
    if (session.gameState === STATE.GAMEOVER && session.themeMode === "ink") {
      const upperHeight = Math.max(0, Math.min(rect.height, resultPanel.getBoundingClientRect().top - rect.top));
      return fit(rect.width, upperHeight || rect.height * .46, true);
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
    ctx.scale(step, step * layout.tilt);
    if (layout.depth) {
      ctx.fillStyle = session.themeMode === "cafe" ? "#dcd0bf" : "#145239";
      ctx.fillRect(0, size, size, layout.depth / (step * layout.tilt));
    }

    ctx.fillStyle = "#176641";
    ctx.fillRect(0, 0, size, size);
    ctx.lineWidth = Math.max(.025, 1 / step);
    ctx.strokeStyle = "#0a3925";
    ctx.beginPath();
    for (let i = 1; i < size; i++) {
      ctx.moveTo(i, 0);
      ctx.lineTo(i, size);
      ctx.moveTo(0, i);
      ctx.lineTo(size, i);
    }
    ctx.stroke();
    ctx.strokeRect(0, 0, size, size);
    ctx.font = "700 .30px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = .035;
    for (let i = 0; i < size * size; i++) {
      const x = i % size + .5, y = Math.floor(i / size) + .5;
      const ratio = session.board[i];
      if (ratio < 0) {
        if (i === hovered) {
          ctx.strokeStyle = "#d0f3dd";
          ctx.beginPath();
          ctx.arc(x, y, .3, 0, 2 * Math.PI);
          ctx.stroke();
        } else {
          disk(ctx, x, y, .035, "#5ea483");
        }
        continue;
      }

      const mixed = ratio > 0 && ratio < 1;
      disk(ctx, x, y, .42, blend(ratio, colors));
      ctx.strokeStyle = "#0a3925";
      ctx.stroke();
      if (mixed) {
        const barY = y + (showPercentages ? .10 : -.053);
        ctx.fillStyle = solid(colors.light);
        ctx.fillRect(x - .265, barY - .013, .53, .132);
        ratioBar(ctx, x - .25, barY, .5, .106, ratio, colors);
      }
      if (showPercentages) {
        ctx.fillStyle = ratio > .60 ? "#fff" : "#101612";
        ctx.fillText(Math.round(ratio * 100) + "%", x, y - (mixed ? .075 : 0), .78);
      }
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
