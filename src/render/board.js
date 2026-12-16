"use strict";

const BoardView = (function () {
  // =========================================================
  // 3D Scene, Melting Pedestal, Analytic 2.5D Metaball Fluid
  // =========================================================
  var scene, camera, renderer;
  const container = document.getElementById("canvas-container");
  const gameViewport = document.getElementById("gameViewport");
  const resultWindow = document.getElementById("resultBoardWindow");
  const boardArea = document.getElementById("boardArea");
  let viewportWidth = 1;
  let viewportHeight = 1;
  var boardGroup;
  var pedestalMat, spillMat, fluidMat, fluidMesh;
  let cupCapture;
  var boardDataArray = new Uint8Array(10 * 10 * 4);
  var boardDataTex;
  var dripMeshes = [];
  var dripData = [];
  var dropMesh = null;
  var dropAnim = null;
  var hoverRingMesh = null;

  var MAX_RIPPLES = 8;
  var rippleUniforms = [];
  var ripplePtr = 0;

  var SPLASH_POOL = 28;
  var splashParticles = [];
  var splashMeshGroup = null;

  var camCurrentPos = null;
  var camTargetPos = null;
  var camCurrentLookAt = null;
  var camTargetLookAt = null;
  var smoothBlackRatio = 0.5;
  var raycaster = null;
  var planeY0 = null;
  var ndcVec = null;
  var hitVec = null;
  var threeReady = false;
  var clockStart = performance.now();
  var lastFrameTime = performance.now();
  let animationFrame, flatImpactFrame;
  var pausedElapsedOffset = 0;
  var pauseStartedAt = 0;

  function getSimTime() {
    if (session.gameState === STATE.PAUSED) {
      return (pauseStartedAt - clockStart - pausedElapsedOffset) * 0.001;
    }
    return (performance.now() - clockStart - pausedElapsedOffset) * 0.001;
  }

  function addRipple(gridX, gridZ, strength) {
    if (session.lowGraphics || !rippleUniforms.length) return;
    rippleUniforms[ripplePtr].set(gridX, gridZ, getSimTime(), strength || 1.0);
    ripplePtr = (ripplePtr + 1) % MAX_RIPPLES;
  }

  // Both themes share the same green playing surface.
  function createBoardCanvasTexture(N) {
    var size = 1024;
    var cvs = document.createElement("canvas");
    cvs.width = size;
    cvs.height = size;
    var ctx = cvs.getContext("2d");

    var grad = ctx.createRadialGradient(size * 0.5, size * 0.45, size * 0.05, size * 0.5, size * 0.5, size * 0.72);
    grad.addColorStop(0, "#197c4c");
    grad.addColorStop(0.65, "#11633b");
    grad.addColorStop(1, "#0b492b");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    const matcha = CafeTheme.isMatcha();
    var step = size / N;
    if (matcha) {
      ctx.fillStyle = "#4a2e1b";
      ctx.fillRect(0, 0, size, size);
      ctx.fillStyle = "#412716";
      for (let r=0; r<N; r++) for (let c=(r+1)%2; c<N; c+=2)
        ctx.fillRect(c*step, r*step, step, step);
    }

    // Subtle center guide markers for every cell
    for (var r = 0; r < N; r++) {
      for (var c = 0; c < N; c++) {
        var cx = (c + 0.5) * step;
        var cy = (r + 0.5) * step;
        ctx.beginPath();
        ctx.arc(cx, cy, step * 0.14, 0, Math.PI * 2);
        ctx.strokeStyle = matcha ? "rgba(235,224,199,.16)" : "rgba(167, 243, 208, 0.16)";
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(cx, cy, step * 0.032, 0, Math.PI * 2);
        ctx.fillStyle = matcha ? "rgba(235,224,199,.25)" : "rgba(167, 243, 208, 0.25)";
        ctx.fill();
      }
    }

    // Grid lines
    ctx.strokeStyle = matcha ? "#2a170c" : "rgba(3, 24, 14, 0.72)";
    ctx.lineWidth = Math.max(2, Math.floor(size / 260));
    for (var i = 0; i <= N; i++) {
      var p = i * step;
      ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, size); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(size, p); ctx.stroke();
    }

    if (matcha) {
      const frame = ctx.createLinearGradient(0,0,size,size);
      frame.addColorStop(0,"#3b2314"); frame.addColorStop(.5,"#2b180d"); frame.addColorStop(1,"#1e1008");
      ctx.strokeStyle = frame;
      ctx.lineWidth = Math.min(step*.11,14);
      ctx.strokeRect(0,0,size,size);
    }

    // Star dots for 8x8
    if (N === 8) {
      var stars = [[2,2],[2,6],[6,2],[6,6]];
      ctx.fillStyle = matcha ? "#2a170c" : "rgba(3, 24, 14, 0.85)";
      for (var s = 0; s < stars.length; s++) {
        ctx.beginPath();
        ctx.arc(stars[s][0] * step, stars[s][1] * step, 7, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    var tex = new THREE.CanvasTexture(cvs);
    tex.anisotropy = 4;
    return tex;
  }

  function init() {
    try {
      if (session.lowGraphics) {
        if (!FlatBoard.init(container)) throw new Error("2D canvas unavailable");
        resizeBoard();
      } else {
        if (!initThreeScene()) return false;
        if (renderer.domElement.parentElement !== container) {
          container.replaceChildren(renderer.domElement);
          resizeBoard();
        }
      }
      return true;
    } catch (error) {
      const type = session.lowGraphics ? "2D" : "3D";
      ErrorNotice.showError(type + "描画の初期化に失敗しました: " + error.message);
      return false;
    }
  }

  function initThreeScene() {
    if (threeReady) return true;
    if (typeof THREE === "undefined") {
      ErrorNotice.showError("3D描画に必要なファイルを読み込めませんでした。vendor フォルダが index.html と同じ場所にあるか確認してください。");
      return false;
    }
    rippleUniforms = [];
    for (var ri = 0; ri < MAX_RIPPLES; ri++) rippleUniforms.push(new THREE.Vector4(0, 0, -100, 0));
    camCurrentPos = new THREE.Vector3(0, 14, 9);
    camTargetPos = new THREE.Vector3(0, 14, 9);
    camCurrentLookAt = new THREE.Vector3(0, -0.35, 0);
    camTargetLookAt = new THREE.Vector3(0, -0.35, 0);
    raycaster = new THREE.Raycaster();
    planeY0 = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    ndcVec = new THREE.Vector2();
    hitVec = new THREE.Vector3();
    projVec = new THREE.Vector3();

    scene = new THREE.Scene();
    const cafe = CafeTheme.isDrink();
    scene.background = new THREE.Color(CafeTheme.isMatcha() ? 0x122e17 : cafe ? 0x1b100b : 0x06130d);

    camera = new THREE.PerspectiveCamera(38, 1, 0.1, 120);
    renderer = new THREE.WebGLRenderer({
      antialias: true, powerPreference: "high-performance"
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    container.replaceChildren(renderer.domElement);

    renderer.domElement.addEventListener("webglcontextlost", function (e) {
      e.preventDefault();
      if (!session.lowGraphics) {
        ErrorNotice.showError("WebGLコンテキストが失われました。ページを再読み込みしてください。");
      }
    });

    // Lighting
    scene.add(new THREE.AmbientLight(0xd8f3e5, 0.65));
    var dir1 = new THREE.DirectionalLight(0xffffff, 0.95);
    dir1.position.set(-8, 16, 8);
    scene.add(dir1);
    var dir2 = new THREE.DirectionalLight(0x88ffd0, 0.42);
    dir2.position.set(9, 10, -7);
    scene.add(dir2);

    // DataTexture (10x10 RGBA)
    boardDataTex = new THREE.DataTexture(boardDataArray, 10, 10, THREE.RGBAFormat, THREE.UnsignedByteType);
    boardDataTex.magFilter = THREE.NearestFilter;
    boardDataTex.minFilter = THREE.NearestFilter;
    boardDataTex.needsUpdate = true;

    boardGroup = new THREE.Group();
    scene.add(boardGroup);

    // Drop mesh
    var dropGeo = new THREE.SphereGeometry(0.38, 24, 18);
    var dropMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.12, metalness: 0.1 });
    dropMesh = new THREE.Mesh(dropGeo, dropMat);
    dropMesh.visible = false;
    scene.add(dropMesh);

    // PC Hover Guide Ring on empty cells
    var ringGeo = new THREE.RingGeometry(0.24, 0.34, 28);
    var ringMat = new THREE.MeshBasicMaterial({ color: 0x6ee7b7, transparent: true, opacity: 0.78, side: THREE.DoubleSide, depthWrite: false });
    hoverRingMesh = new THREE.Mesh(ringGeo, ringMat);
    hoverRingMesh.rotation.x = -Math.PI * 0.5;
    hoverRingMesh.position.set(0, 0.04, 0);
    hoverRingMesh.visible = false;
    scene.add(hoverRingMesh);

    // Splash particle pool
    splashMeshGroup = new THREE.Group();
    scene.add(splashMeshGroup);
    var spGeo = new THREE.SphereGeometry(0.09, 10, 8);
    for (var i = 0; i < SPLASH_POOL; i++) {
      var spMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.15 });
      var sp = new THREE.Mesh(spGeo, spMat);
      sp.visible = false;
      splashMeshGroup.add(sp);
      splashParticles.push({
        mesh: sp,
        vx: 0, vy: 0, vz: 0,
        life: 0, maxLife: 0.45
      });
    }

    rebuildBoardMeshes(session.boardSize);
    resizeBoard();
    threeReady = true;
    return true;
  }

  function bind() {
    // Commit touch moves on release, so a second finger cancels the gesture.
    let boardTap = null;
    let resultTap = null;
    document.addEventListener("pointerdown", e => {
      resultTap = null;
      if (e.pointerType === "touch" && !e.isPrimary) boardTap = null;
    }, true);
    container.addEventListener("pointerdown", e => {
      if (e.pointerType === "touch" && !e.isPrimary) return;
      if (session.gameState === STATE.RESULT_WAIT) {
        if (e.button !== 0 || session.rulesOpen || session.langModalOpen) return;
        boardTap = {id:e.pointerId, x:e.clientX, y:e.clientY, result:session.gameSessionId};
      } else if (e.pointerType !== "touch") {
        onCanvasPointerDown(e);
      } else {
        boardTap = {id:e.pointerId, x:e.clientX, y:e.clientY, cell:cellAtPointer(e)};
      }
    });
    container.addEventListener("pointercancel", () => { boardTap = resultTap = null; });
    container.addEventListener("pointerup", e => {
      const tap = boardTap;
      boardTap = null;
      if (tap?.id !== e.pointerId || Math.hypot(e.clientX - tap.x, e.clientY - tap.y) >= 12) return;
      if (tap.result !== undefined) {
        resultTap = {sessionId:tap.result, x:e.clientX, y:e.clientY};
      } else {
        onCanvasPointerDown(e, tap.cell);
      }
    });
    // Keep the same hit target until the click. A touch browser can hit-test
    // again before its compatibility click; the result buttons must not
    // appear under the released finger until that click has reached the board.
    container.addEventListener("click", e => {
      const tap = resultTap;
      resultTap = null;
      if (tap?.sessionId !== session.gameSessionId || session.gameState !== STATE.RESULT_WAIT ||
          session.rulesOpen || session.langModalOpen ||
          Math.hypot(e.clientX - tap.x, e.clientY - tap.y) >= 12) return;
      Results.showResultModal();
    });
    container.addEventListener("pointermove", onCanvasPointerMove);
    container.addEventListener("pointerleave", () => {
      hideHover();
      container.style.cursor = "default";
    });
    const visibleViewport = window.visualViewport;
    visibleViewport?.addEventListener("resize", resizeBoard);
    visibleViewport?.addEventListener("scroll", resizeBoard);
    if (typeof ResizeObserver === "function") {
      const observer = new ResizeObserver(() => {
        if (session.lowGraphics || (!session.homeActive && (session.gameState !== STATE.GAMEOVER || resultWindow?.getBoundingClientRect().height || Results.isReviewingBoard()))) {
          updateCameraTarget(true);
        }
      });
      observer.observe(boardArea);
      if (resultWindow) observer.observe(resultWindow);
    }
  }

  function rebuildBoardMeshes(N) {
    if (session.lowGraphics || !boardGroup) return;
    var disposedGeos = [];
    while (boardGroup.children.length > 0) {
      var child = boardGroup.children[0];
      boardGroup.remove(child);
      if (child.geometry && disposedGeos.indexOf(child.geometry) === -1) {
        child.geometry.dispose();
        disposedGeos.push(child.geometry);
      }
      if (child.material) {
        if (child.material.map && child.material.map !== boardDataTex) {
          child.material.map.dispose();
        }
        child.material.dispose();
      }
    }
    dripMeshes = [];
    dripData = [];

    const cafe = CafeTheme.isDrink();
    var boardW = N;
    var pedW = boardW + 0.85;
    var pedH = 2.2;

    // 1. Melting Liquid Pedestal (height 2.2)
    var pedGeo = new THREE.BoxGeometry(pedW, pedH, pedW, 24, 14, 24);
    pedestalMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBlackRatio: { value: 0.5 },
        uCafe: { value: cafe },
        uMatcha: { value: CafeTheme.isMatcha() }
      },
      vertexShader: BoardShaders.PEDESTAL_VS,
      fragmentShader: BoardShaders.PEDESTAL_FS
    });
    var pedMesh = new THREE.Mesh(pedGeo, pedestalMat);
    pedMesh.position.set(0, -pedH * 0.5 - 0.04, 0);
    boardGroup.add(pedMesh);

    // 2. Melting Spill Pool beneath pedestal
    var spillSize = pedW * 1.62;
    var spillGeo = new THREE.PlaneGeometry(spillSize, spillSize, 1, 1);
    spillMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBlackRatio: { value: 0.5 },
        uCafe: { value: cafe },
        uMatcha: { value: CafeTheme.isMatcha() }
      },
      vertexShader: BoardShaders.SPILL_VS,
      fragmentShader: BoardShaders.SPILL_FS,
      transparent: true,
      depthWrite: false
    });
    var spillMesh = new THREE.Mesh(spillGeo, spillMat);
    spillMesh.rotation.x = -Math.PI * 0.5;
    spillMesh.position.set(0, -pedH - 0.06, 0);
    boardGroup.add(spillMesh);

    // 3. 16 Animated 3D Drips falling down the 4 sides
    const dripColors = CafeTheme.isMatcha() ? [0x1c4f2a,0xfbf7ec] : cafe ? [0x301408, 0xf4e3cd] : [0x121719, 0xe2e8f0];
    var dripGeo = new THREE.SphereGeometry(0.16, 12, 10);
    for (var i = 0; i < 16; i++) {
      var side = i % 4;
      var frac = ((Math.floor(i / 4) + 0.5) / 4 - 0.5) * (pedW * 0.82);
      var dMat = new THREE.MeshStandardMaterial({
        color: dripColors[i % 2],
        roughness: cafe ? 0.78 : 0.14,
        metalness: cafe ? 0 : 0.1
      });
      var dm = new THREE.Mesh(dripGeo, dMat);
      boardGroup.add(dm);
      dripMeshes.push(dm);
      dripData.push({
        side: side,
        offset: frac,
        halfW: pedW * 0.5 + 0.05,
        pedH: pedH,
        phase: ((i * 2.399963) % (Math.PI * 2)),
        speed: 0.48 + ((i * 7) % 11) * 0.03
      });
    }

    // 4. Green Othello Surface (Single Plane at y=0)
    var surfGeo = new THREE.PlaneGeometry(boardW, boardW, 1, 1);
    var surfMat = new THREE.MeshStandardMaterial({
      map: createBoardCanvasTexture(N),
      roughness: 0.62,
      metalness: 0.04
    });
    var surfMesh = new THREE.Mesh(surfGeo, surfMat);
    surfMesh.rotation.x = -Math.PI * 0.5;
    surfMesh.position.set(0, 0, 0);
    boardGroup.add(surfMesh);

    // 5. Analytic 2.5D Metaball Fluid Surface (y = 0.025)
    var fluidGeo = new THREE.PlaneGeometry(boardW, boardW, 1, 1);
    fluidMat = new THREE.ShaderMaterial({
      uniforms: {
        uBoardTex: { value: boardDataTex },
        uCupRatio: { value: -1 },
        uGridSize: { value: N },
        uTime: { value: 0 },
        uRipples: { value: rippleUniforms },
        uCafe: { value: cafe },
        uMatcha: { value: CafeTheme.isMatcha() }
      },
      vertexShader: BoardShaders.FLUID_VS,
      fragmentShader: BoardShaders.FLUID_FS,
      transparent: true,
      depthWrite: false
    });
    fluidMesh = new THREE.Mesh(fluidGeo, fluidMat);
    fluidMesh.rotation.x = -Math.PI * 0.5;
    fluidMesh.position.set(0, 0.025, 0);
    boardGroup.add(fluidMesh);
  }

  function updateCameraTarget(immediate) {
    if (session.lowGraphics) {
      FlatBoard.invalidate();
      return;
    }
    if (!camera) return;
    var aspect = viewportWidth / viewportHeight;
    var vFovRad = THREE.MathUtils.degToRad(camera.fov);
    var hFovRad = 2 * Math.atan(Math.tan(vFovRad * 0.5) * aspect);

    if (session.gameState === STATE.GAMEOVER) {
      const viewport = gameViewport.getBoundingClientRect();
      const area = resultWindow?.getBoundingClientRect();
      const width = area?.width || viewportWidth;
      const height = area?.height || Math.max(1, viewportHeight - 64);
      const centerX = area?.width ? area.left - viewport.left + width * .5 : viewportWidth * .5;
      const centerY = area?.height ? area.top - viewport.top + height * .5 : height * .5;
      camera.setViewOffset(viewportWidth, viewportHeight, viewportWidth * .5 - centerX,
        viewportHeight * .5 - centerY, viewportWidth, viewportHeight);
      const resultSpan = session.boardSize + 1.45;
      const rDistH = (resultSpan * .56) / (Math.tan(hFovRad * .5) * width / viewportWidth);
      const rDistV = (resultSpan * .56) / (Math.tan(vFovRad * .5) * height / viewportHeight);
      camTargetPos.set(0, Math.max(rDistH, rDistV), .01);
      camTargetLookAt.set(0, 0, 0);
    } else {
      const areaWidth = Math.max(1, boardArea.clientWidth);
      const areaHeight = Math.max(1, boardArea.clientHeight);
      const centerX = boardArea.offsetLeft + areaWidth * 0.5;
      const centerY = boardArea.offsetTop + areaHeight * 0.5;
      // Fit inside the space between the HUD and notices while drawing the backdrop full-screen.
      const boardFov = 2 * Math.atan(Math.tan(vFovRad * 0.5) * areaHeight / viewportHeight);
      const boardHorizontalFov = 2 * Math.atan(Math.tan(hFovRad * 0.5) * areaWidth / viewportWidth);
      camera.setViewOffset(viewportWidth, viewportHeight, viewportWidth * 0.5 - centerX, viewportHeight * 0.5 - centerY,
        viewportWidth, viewportHeight);
      setPlayCameraTarget(camTargetPos, camTargetLookAt, boardFov, boardHorizontalFov);
    }
    if (immediate) {
      camCurrentPos.copy(camTargetPos);
      camCurrentLookAt.copy(camTargetLookAt);
      camera.position.copy(camCurrentPos);
      camera.lookAt(camCurrentLookAt);
      camera.updateMatrixWorld(true);
    }
  }

  function setPlayCameraTarget(position, lookAt, vFovRad, hFovRad) {
    var targetSpan = session.boardSize + 1.9;
    var distH = (targetSpan * 0.5) / Math.tan(hFovRad * 0.5);
    var distV = (targetSpan * 0.56) / Math.tan(vFovRad * 0.5);
    var distance = Math.max(distH, distV) * 1.06;
    if (session.isTopDownView) {
      position.set(0, distance * 1.02, 0.01);
      lookAt.set(0, 0, 0);
    } else {
      position.set(0, distance * 0.88, distance * 0.56);
      lookAt.set(0, -0.35, 0.15);
    }
  }

  function drawResultCup(ratio) {
    const size = 256;
    if (!cupCapture) {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext("2d");
      const view = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 50);
      view.position.set(0, 15, 0);
      view.up.set(0, 0, -1);
      view.lookAt(0, 0, 0);
      const stage = new THREE.Scene();
      stage.background = new THREE.Color();
      const settled = new THREE.DataTexture(new Uint8Array(boardDataArray.length), 10, 10);
      cupCapture = {stage, view, settled, canvas, ctx, image:ctx.createImageData(size, size),
        target:new THREE.WebGLRenderTarget(size, size, {depthBuffer:false}),
        bytes:new Uint8Array(size * size * 4), frame:-1, game:-1};
    }
    const cap = cupCapture;
    const cupTime = CafeCup.motionTime();
    const frame = Math.floor(cupTime * 30);
    // Only the board's actual fluid geometry and material enter this scene.
    // Rebind them when a rematch or a new board size rebuilds the board.
    if (cap.game !== session.gameSessionId || cap.mesh?.geometry !== fluidMesh.geometry) {
      if (cap.mesh) cap.stage.remove(cap.mesh);
      cap.mesh = fluidMesh.clone();
      cap.stage.add(cap.mesh);
      cap.view.zoom = 2 / session.boardSize;
      cap.view.updateProjectionMatrix();
      writeBoardPixels(cap.settled.image.data, true);
      cap.settled.needsUpdate = true;
      cap.game = session.gameSessionId;
      cap.frame = -1;
    }
    if (frame === cap.frame) return;
    const target = renderer.getRenderTarget();
    const {uBoardTex, uTime} = fluidMat.uniforms;
    const previousTexture = uBoardTex.value, previousTime = uTime.value;
    try {
      uBoardTex.value = cap.settled;
      fluidMat.uniforms.uCupRatio.value = ratio;
      uTime.value = cupTime;
      renderer.setRenderTarget(cap.target);
      renderer.render(cap.stage, cap.view);
      renderer.readRenderTargetPixels(cap.target, 0, 0, size, size, cap.bytes);
    } finally {
      renderer.setRenderTarget(target);
      fluidMat.uniforms.uCupRatio.value = -1;
      uBoardTex.value = previousTexture;
      uTime.value = previousTime;
    }
    // WebGL's bottom row is the last row on the cup canvas.
    const stride = size * 4;
    for (let row = 0; row < size; row++) {
      cap.image.data.set(cap.bytes.subarray(row * stride, (row + 1) * stride), (size - 1 - row) * stride);
    }
    cap.ctx.putImageData(cap.image, 0, 0);
    CafeCup.renderResult(cupTime, ratio, cap.canvas);
    cap.frame = frame;
  }

  function captureResultBoard(context, width, top, blackRatio) {
    if (session.lowGraphics) return FlatBoard.capture(context, width, top);
    if (!threeReady || !fluidMat || renderer.getContext().isContextLost()) return false;

    const shareCamera = camera.clone();
    shareCamera.clearViewOffset();
    const lookAt = new THREE.Vector3();
    const fov = THREE.MathUtils.degToRad(shareCamera.fov);
    setPlayCameraTarget(shareCamera.position, lookAt, fov, fov);
    shareCamera.aspect = 1;
    shareCamera.updateProjectionMatrix();
    shareCamera.lookAt(lookAt);

    const target = new THREE.WebGLRenderTarget(width, width);
    const settled = new THREE.DataTexture(new Uint8Array(boardDataArray.length), 10, 10);
    writeBoardPixels(settled.image.data, true);
    settled.needsUpdate = true;
    const previousTarget = renderer.getRenderTarget();
    const {uBoardTex, uTime} = fluidMat.uniforms;
    const time = uTime.value;
    const pedestalRatio = pedestalMat.uniforms.uBlackRatio;
    const spillRatio = spillMat.uniforms.uBlackRatio;
    const previousPedestalRatio = pedestalRatio.value;
    const previousSpillRatio = spillRatio.value;
    const dropWasVisible = dropMesh.visible;
    const splashesWereVisible = splashMeshGroup.visible;
    const pixels = new Uint8Array(width * width * 4);
    try {
      uBoardTex.value = settled;
      uTime.value = getSimTime() + 2;
      pedestalRatio.value = spillRatio.value = blackRatio;
      dropMesh.visible = splashMeshGroup.visible = false;
      renderer.setRenderTarget(target);
      renderer.render(scene, shareCamera);
      renderer.readRenderTargetPixels(target, 0, 0, width, width, pixels);
    } finally {
      renderer.setRenderTarget(previousTarget);
      uBoardTex.value = boardDataTex;
      uTime.value = time;
      pedestalRatio.value = previousPedestalRatio;
      spillRatio.value = previousSpillRatio;
      dropMesh.visible = dropWasVisible;
      splashMeshGroup.visible = splashesWereVisible;
      settled.dispose();
      target.dispose();
    }
    if (pixels[3] === 0 || renderer.getContext().isContextLost()) return false;

    // WebGL reads rows from the bottom and the share image starts at the top.
    const image = context.createImageData(width, width);
    const stride = width * 4;
    for (let row = 0; row < width; row++) {
      image.data.set(pixels.subarray(row * stride, (row + 1) * stride), (width - row - 1) * stride);
    }
    context.putImageData(image, 0, top);
    return true;
  }

  function spawnSplash(wx, wz, player) {
    if (session.lowGraphics) return;
    const cafe = CafeTheme.isDrink();
    var col = CafeTheme.isMatcha() ? (player === 1 ? 0x1c4f2a : 0xfbf7ec) :
      player === 1 ? (cafe ? 0x36180d : 0x111518) : (cafe ? 0xffe9d0 : 0xf1f5f9);
    var count = 10;
    for (var i = 0; i < SPLASH_POOL && count > 0; i++) {
      var p = splashParticles[i];
      if (p.life <= 0) {
        var ang = Math.random() * Math.PI * 2;
        var spd = 1.6 + Math.random() * 2.2;
        p.mesh.position.set(wx, 0.15, wz);
        p.mesh.material.color.setHex(col);
        p.mesh.scale.setScalar(0.8 + Math.random() * 0.6);
        p.mesh.visible = true;
        p.vx = Math.cos(ang) * spd;
        p.vy = 2.6 + Math.random() * 2.1;
        p.vz = Math.sin(ang) * spd;
        p.maxLife = 0.38 + Math.random() * 0.18;
        p.life = p.maxLife;
        count--;
      }
    }
  }

  function syncDataTexture() {
    if (session.lowGraphics) {
      session.displayBoard.set(session.board);
      FlatBoard.invalidate();
      return;
    }
    if (!boardDataTex) return;
    writeBoardPixels(boardDataArray, false);
    boardDataTex.needsUpdate = true;
  }

  function writeBoardPixels(pixels, settled) {
    var N = session.boardSize;
    var board = settled ? session.board : session.displayBoard;
    pixels.fill(0);
    for (var r = 0; r < N; r++) {
      for (var c = 0; c < N; c++) {
        var idx = r * N + c;
        var texIdx = (r * 10 + c) * 4;
        if (board[idx] >= 0.0) {
          // Elastic spring overshoot for newly dropped liquid
          var age = settled ? 1.0 : session.cellAge[idx];
          var pres = 1.0;
          if (age < 0.45) {
            var t = age / 0.45;
            pres = 1.0 - Math.exp(-6.0 * t) * Math.cos(10.0 * t);
            pres = Math.max(0.08, Math.min(1.22, pres));
          }
          pixels[texIdx] = Math.round((pres / 1.25) * 255);
          pixels[texIdx + 1] = Math.round(Math.max(0, Math.min(1, board[idx])) * 255);
          pixels[texIdx + 2] = settled ? 0 : Math.round(Math.max(0, Math.min(1, session.cellEnergy[idx])) * 255);
          pixels[texIdx + 3] = settled ? 128 : Math.round(Math.max(0, Math.min(1, 0.5 + session.cellBounce[idx] * 0.5)) * 255);
        }
      }
    }
  }

  // =========================================================
  // 2D % Overlay Labels
  // =========================================================
  var labelPool = [];
  var labelsContainer = document.getElementById("labels-container");
  var projVec = null;

  function ensureLabelPool(count) {
    while (labelPool.length < count) {
      var el = document.createElement("div");
      el.className = "cell-label";
      el.style.display = "none";
      labelsContainer.appendChild(el);
      labelPool.push(el);
    }
  }

  function updateCellLabels() {
    if (session.lowGraphics) {
      labelsContainer.style.display = "none";
      FlatBoard.invalidate();
      return;
    }
    if (!session.showPercentages || session.gameState === STATE.HOME || (session.gameState === STATE.GAMEOVER && !Results.isReviewingBoard()) || !camera || !projVec) {
      labelsContainer.style.display = "none";
      return;
    }
    labelsContainer.style.display = "block";
    var N = session.boardSize;
    var total = N * N;
    ensureLabelPool(total);
    var w = viewportWidth;
    var h = viewportHeight;

    // The back row has the smallest cell spacing in the oblique view.
    const back = (1 - N) * 0.5;
    projVec.set(0, 0.2, back).project(camera);
    const startX = projVec.x, startY = projVec.y;
    const cellWidth = (projVec.set(1, 0.2, back).project(camera).x - startX) * w * 0.5;
    const cellHeight = (startY - projVec.set(0, 0.2, back + 1).project(camera).y) * h * 0.5;
    const fontSize = Math.max(1, Math.min(11, (cellWidth - 3) / 3.3, (cellHeight - 3) / 1.4));
    labelsContainer.style.fontSize = fontSize.toFixed(1) + "px";

    for (var i = 0; i < labelPool.length; i++) {
      var el = labelPool[i];
      if (i >= total || session.displayBoard[i] < 0.0) {
        el.style.display = "none";
        continue;
      }
      var r = Math.floor(i / N);
      var c = i % N;
      var wx = (c + 0.5) - N * 0.5;
      var wz = (r + 0.5) - N * 0.5;
      projVec.set(wx, 0.2, wz).project(camera);
      if (projVec.z > 1) {
        el.style.display = "none";
        continue;
      }
      var sx = (projVec.x * 0.5 + 0.5) * w;
      var sy = (-projVec.y * 0.5 + 0.5) * h;
      var committed = session.board[i];
      el.textContent = GameUI.formatCellPercentage?.(session.displayBoard[i], committed) ??
        (Math.round(session.displayBoard[i] * 100) + "%");
      el.className = "cell-label " + (BoardRules.floatToQ(committed) >= 5000 ? "dark-cell" : "light-cell");
      el.style.left = sx + "px";
      el.style.top = sy + "px";
      el.style.display = "block";
    }
  }

  // =========================================================
  // Input Handling
  // =========================================================
  function cellAtPointer(e) {
    if (session.lowGraphics) return FlatBoard.cellAtPointer(e);
    if (!renderer) return -1;
    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return -1;
    ndcVec.set((e.clientX - rect.left) / rect.width * 2 - 1,
      1 - (e.clientY - rect.top) / rect.height * 2);
    raycaster.setFromCamera(ndcVec, camera);
    if (!raycaster.ray.intersectPlane(planeY0, hitVec)) return -1;
    const n = session.boardSize;
    const col = Math.floor(hitVec.x + n / 2), row = Math.floor(hitVec.z + n / 2);
    return row >= 0 && row < n && col >= 0 && col < n ? row * n + col : -1;
  }

  function onCanvasPointerMove(e) {
    if (e.pointerType === "touch" || session.rulesOpen || session.langModalOpen) {
      hideHover();
      return;
    }
    const canPlace = session.gameState === STATE.PLAYING &&
      (session.gameMode !== "online" || OnlineRoom.canMove()) &&
      (session.gameMode !== "cpu" || session.currentTurn === session.humanColor);
    const cell = canPlace ? cellAtPointer(e) : -1;
    const emptyCell = cell >= 0 && session.board[cell] < 0;
    container.style.cursor = emptyCell || session.gameState === STATE.RESULT_WAIT ? "pointer" : "default";
    if (!emptyCell) {
      hideHover();
    } else if (session.lowGraphics) {
      FlatBoard.setHover(cell);
    } else if (hoverRingMesh) {
      const N = session.boardSize;
      const c = cell % N, r = Math.floor(cell / N);
      hoverRingMesh.position.set((c + 0.5) - N * 0.5, 0.04, (r + 0.5) - N * 0.5);
      hoverRingMesh.material.color.setHex(session.currentTurn === 1 ? 0x34d399 : 0xf8fafc);
      hoverRingMesh.visible = true;
    }
  }

  function onCanvasPointerDown(e, startCell) {
    if (e.pointerType !== "touch" && e.button !== 0) return;
    if (session.rulesOpen || session.langModalOpen) return;
    if (session.gameState !== STATE.PLAYING) return;
    if (session.gameMode === "cpu" && session.currentTurn !== session.humanColor) return;

    const cell = cellAtPointer(e);
    if (cell < 0 || session.board[cell] >= 0) return;
    if (startCell !== undefined && startCell !== cell) return;
    const row = Math.floor(cell / session.boardSize), col = cell % session.boardSize;
    if (session.gameMode === "online") OnlineRoom.move(row, col);
    else Match.executeMove(row, col, session.currentTurn, session.gameSessionId);
  }

  // =========================================================
  // Animation Loop
  // =========================================================
  function startAnimation() {
    if (animationFrame !== undefined) return;
    lastFrameTime = performance.now();
    animationFrame = requestAnimationFrame(animate);
  }

  function stopAnimation() {
    if (animationFrame === undefined) return;
    cancelAnimationFrame(animationFrame);
    animationFrame = undefined;
  }

  function finishDrop() {
    const finished = dropAnim;
    clearDrop();
    Match.finishDropImpact(finished);
    if (session.gameMode === "online") OnlineRoom.afterImpact();
  }

  function scheduleFlatImpact() {
    if (flatImpactFrame !== undefined) return;
    flatImpactFrame = requestAnimationFrame(() => {
      flatImpactFrame = undefined;
      if (!dropAnim || session.gameState !== STATE.ANIMATING) return;
      finishDrop();
      syncDataTexture();
    });
  }

  function animate(nowMs) {
    animationFrame = requestAnimationFrame(animate);
    var dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameTime) * 0.001));
    lastFrameTime = nowMs;

    const cafeResultVisible = CafeTheme.resultVisible();
    if (session.homeActive || cafeResultVisible) HomeFluid.renderHomeFluid(dt);
    if (session.homeActive) {
      if (CafeTheme.isDrink()) CafeCup.renderHome();
      else HomeEmblem.renderHomeEmblem();
    }

    if (!session.homeActive && session.gameState !== STATE.PAUSED && renderer && scene && camera) {
      var simT = getSimTime();

      // Drop animation
      if (dropAnim) {
        dropAnim.elapsed += dt;
        var p = Math.min(1.0, dropAnim.elapsed / dropAnim.duration);
        var ease = p * p;
        dropMesh.position.y = 4.2 * (1.0 - ease) + 0.12;
        dropMesh.scale.set(1.0 - 0.16 * p, 1.0 + 0.35 * p, 1.0 - 0.16 * p);
        if (p >= 1.0) finishDrop();
      }

      // Per-cell fluid diffusion & spring decay
      var total = session.boardSize * session.boardSize;
      var dirty = false;
      for (var i = 0; i < total; i++) {
        if (session.board[i] >= 0.0) {
          if (session.cellAge[i] < 1.0) {
            session.cellAge[i] += dt;
            dirty = true;
          }
          if (session.cellMixProgress[i] < 1.0) {
            session.cellMixProgress[i] = Math.min(1.0, session.cellMixProgress[i] + dt / 0.72);
            var mp = 1.0 - Math.pow(1.0 - session.cellMixProgress[i], 3.0);
            session.displayBoard[i] = session.prevBoard[i] + (session.board[i] - session.prevBoard[i]) * mp;
            dirty = true;
          } else {
            session.displayBoard[i] = session.board[i];
          }
          if (session.cellEnergy[i] > 0.001) {
            session.cellEnergy[i] = Math.max(0.0, session.cellEnergy[i] - dt * 0.42);
            dirty = true;
          }
          if (Math.abs(session.cellBounce[i]) > 0.001) {
            session.cellBounce[i] *= Math.exp(-dt * 5.2);
            dirty = true;
          }
        }
      }
      if (dirty) syncDataTexture();

      // Update splash particles
      for (var s = 0; s < SPLASH_POOL; s++) {
        var sp = splashParticles[s];
        if (sp.life > 0) {
          sp.life -= dt;
          if (sp.life <= 0) {
            sp.mesh.visible = false;
          } else {
            sp.vy -= 12.5 * dt;
            sp.mesh.position.x += sp.vx * dt;
            sp.mesh.position.y = Math.max(0.04, sp.mesh.position.y + sp.vy * dt);
            sp.mesh.position.z += sp.vz * dt;
            sp.mesh.scale.setScalar((sp.life / sp.maxLife) * 0.9);
          }
        }
      }

      // Smooth pedestal marble ratio
      var st = BoardRules.computeBoardStats(session.board, session.boardSize);
      smoothBlackRatio += (st.blackPct / 100.0 - smoothBlackRatio) * Math.min(1.0, dt * 3.0);

      if (fluidMat) fluidMat.uniforms.uTime.value = simT;
      if (pedestalMat) {
        pedestalMat.uniforms.uTime.value = simT;
        pedestalMat.uniforms.uBlackRatio.value = smoothBlackRatio;
      }
      if (spillMat) {
        spillMat.uniforms.uTime.value = simT;
        spillMat.uniforms.uBlackRatio.value = smoothBlackRatio;
      }

      // Animate 16 pedestal drips
      for (var d = 0; d < dripMeshes.length; d++) {
        var dd = dripData[d];
        var prog = ((simT * dd.speed + dd.phase) % 1.0);
        var y = -0.15 - prog * (dd.pedH - 0.1);
        var out = dd.halfW + Math.sin(prog * Math.PI) * 0.12 + prog * 0.25;
        var dm = dripMeshes[d];
        if (dd.side === 0) dm.position.set(dd.offset, y, out);
        else if (dd.side === 1) dm.position.set(dd.offset, y, -out);
        else if (dd.side === 2) dm.position.set(out, y, dd.offset);
        else dm.position.set(-out, y, dd.offset);
        var sc = 0.65 + 0.55 * Math.sin(prog * Math.PI);
        dm.scale.set(sc * 0.85, sc * 1.35, sc * 0.85);
      }

      // Smooth camera position + lookAt transition
      var camLerp = Math.min(1.0, dt * 6.5);
      camCurrentPos.lerp(camTargetPos, camLerp);
      camCurrentLookAt.lerp(camTargetLookAt, camLerp);
      camera.position.copy(camCurrentPos);
      camera.lookAt(camCurrentLookAt);

      if (cafeResultVisible) drawResultCup(st.blackPct / 100);
      else renderer.render(scene, camera);
      updateCellLabels();
    }
  }

  function clearDrop() {
    if (flatImpactFrame !== undefined) {
      cancelAnimationFrame(flatImpactFrame);
      flatImpactFrame = undefined;
    }
    dropAnim = null;
    if (dropMesh) dropMesh.visible = false;
  }

  function resetRipples() {
    if (session.lowGraphics) return;
    for (const uniform of rippleUniforms) uniform.set(0, 0, -100, 0);
  }

  function hideHover() {
    if (session.lowGraphics) FlatBoard.setHover(-1);
    if (hoverRingMesh) hoverRingMesh.visible = false;
  }

  function pauseClock() {
    pauseStartedAt = performance.now();
  }

  function resumeClock() {
    pausedElapsedOffset += performance.now() - pauseStartedAt;
    if (session.lowGraphics && dropAnim) scheduleFlatImpact();
  }

  function resizeBoard() {
    const viewport = window.visualViewport;
    if (viewport?.width > 0 && viewport.height > 0) {
      gameViewport.style.left = viewport.pageLeft + "px";
      gameViewport.style.top = viewport.pageTop + "px";
      gameViewport.style.width = viewport.width + "px";
      gameViewport.style.height = viewport.height + "px";
    }
    const rect = gameViewport.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    gameViewport.classList.toggle("short-landscape", width >= 540 && height <= 500 && width >= height * 1.4);
    if (session.lowGraphics) {
      FlatBoard.invalidate();
      return;
    }
    if (!camera || !renderer) return;
    if (width !== viewportWidth || height !== viewportHeight) {
      viewportWidth = width;
      viewportHeight = height;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
    }
    updateCameraTarget(true);
    if (session.gameState === STATE.PAUSED) {
      renderer.render(scene, camera);
      updateCellLabels();
    }
  }

  function startDrop(r, c, player, sessionId, N) {
    var wx = (c + 0.5) - N * 0.5;
    var wz = (r + 0.5) - N * 0.5;
    dropAnim = {
      r: r,
      c: c,
      wx: wx,
      wz: wz,
      player: player,
      sessionId: sessionId,
      elapsed: 0,
      duration: 0.22
    };
    if (session.lowGraphics) {
      scheduleFlatImpact();
      return;
    }
    const cafe = CafeTheme.isDrink();
    dropMesh.material.color.setHex(CafeTheme.isMatcha() ? (player === 1 ? 0x1c4f2a : 0xfbf7ec) :
      player === 1 ? (cafe ? 0x36170b : 0x0b0e11) : (cafe ? 0xffedda : 0xf8fafc));
    dropMesh.material.roughness = cafe ? 0.72 : 0.12;
    dropMesh.position.set(wx, 4.2, wz);
    dropMesh.scale.set(1, 1, 1);
    dropMesh.visible = true;
  }

  return {
    init,
    bind,
    addRipple,
    rebuildBoardMeshes,
    updateCameraTarget,
    captureResultBoard,
    spawnSplash,
    syncDataTexture,
    updateCellLabels,
    startAnimation,
    stopAnimation,
    clearDrop,
    resetRipples,
    hideHover,
    pauseClock,
    resumeClock,
    resizeBoard,
    startDrop
  };
})();
