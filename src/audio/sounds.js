"use strict";

const LiquidAudio = (function () {
  // =========================================================
  // Liquid Web Audio Engine (Button SE, Chapun Drop, 9-Tier Fanfare, Defeat)
  // =========================================================
  var audioCtx = null;
  var masterBus = null;
  var noiseBuffer = null;
  var activeResultBus = null;
  var activeResultNodes = [];
  var lastBtnSoundAt = 0;

  function ensureAudio() {
    if (!audioCtx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      audioCtx = new AC();
      var comp = audioCtx.createDynamicsCompressor();
      comp.threshold.setValueAtTime(-12, audioCtx.currentTime);
      comp.knee.setValueAtTime(18, audioCtx.currentTime);
      comp.ratio.setValueAtTime(6, audioCtx.currentTime);
      comp.attack.setValueAtTime(0.005, audioCtx.currentTime);
      comp.release.setValueAtTime(0.18, audioCtx.currentTime);
      masterBus = audioCtx.createGain();
      masterBus.gain.setValueAtTime(0.85, audioCtx.currentTime);
      masterBus.connect(comp);
      comp.connect(audioCtx.destination);

      // Cached 1.0s white noise buffer (zero per-call allocation)
      var sr = audioCtx.sampleRate || 44100;
      noiseBuffer = audioCtx.createBuffer(1, sr, sr);
      var ch = noiseBuffer.getChannelData(0);
      for (var i = 0; i < sr; i++) {
        ch[i] = Math.random() * 2.0 - 1.0;
      }
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(function () {});
    }
    return audioCtx;
  }

  function stopResultAudio() {
    var oldBus = activeResultBus;
    var oldNodes = activeResultNodes;
    activeResultBus = null;
    activeResultNodes = [];
    if (oldBus && audioCtx) {
      try {
        var now = audioCtx.currentTime;
        oldBus.gain.cancelScheduledValues(now);
        oldBus.gain.setValueAtTime(Math.max(0.0001, oldBus.gain.value), now);
        oldBus.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
        for (var i = 0; i < oldNodes.length; i++) {
          try { oldNodes[i].stop(now + 0.065); } catch (e) {}
        }
        setTimeout(function () {
          try { oldBus.disconnect(); } catch (e) {}
        }, 90);
        return;
      } catch (e) {}
    }
    for (var j = 0; j < oldNodes.length; j++) {
      try { oldNodes[j].stop(); } catch (e) {}
    }
  }

  function createResultBus() {
    stopResultAudio();
    if (!audioCtx || !masterBus) return null;
    var bus = audioCtx.createGain();
    bus.gain.setValueAtTime(1.0, audioCtx.currentTime);
    bus.connect(masterBus);
    activeResultBus = bus;
    return bus;
  }

  function scheduleTone(dest, type, freq, startT, dur, peakGain, endFreq, filterFreq) {
    if (!audioCtx || !dest) return null;
    var osc = audioCtx.createOscillator();
    var g = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), startT);
    if (endFreq && endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startT + dur);
    }
    g.gain.setValueAtTime(0.0001, startT);
    var atk = Math.min(0.035, dur * 0.2);
    g.gain.linearRampToValueAtTime(peakGain, startT + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, startT + dur);

    if (filterFreq) {
      var flt = audioCtx.createBiquadFilter();
      flt.type = "lowpass";
      flt.frequency.setValueAtTime(filterFreq, startT);
      osc.connect(flt);
      flt.connect(g);
    } else {
      osc.connect(g);
    }
    g.connect(dest);
    osc.start(startT);
    osc.stop(startT + dur + 0.02);
    return osc;
  }

  function scheduleNoiseBurst(dest, startT, dur, freqStart, freqEnd, qVal, peakGain) {
    if (!audioCtx || !dest || !noiseBuffer) return null;
    var src = audioCtx.createBufferSource();
    src.buffer = noiseBuffer;
    var flt = audioCtx.createBiquadFilter();
    flt.type = "bandpass";
    flt.Q.setValueAtTime(qVal || 2.2, startT);
    flt.frequency.setValueAtTime(Math.max(80, freqStart), startT);
    if (freqEnd && freqEnd !== freqStart) {
      flt.frequency.exponentialRampToValueAtTime(Math.max(80, freqEnd), startT + dur);
    }
    var g = audioCtx.createGain();
    g.gain.setValueAtTime(0.0001, startT);
    g.gain.linearRampToValueAtTime(peakGain, startT + Math.min(0.012, dur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, startT + dur);
    src.connect(flt);
    flt.connect(g);
    g.connect(dest);
    var maxOff = Math.max(0.0, 0.95 - dur);
    src.start(startT, Math.random() * maxOff, dur + 0.02);
    return src;
  }

  // Tactile liquid-touch SE on every button press
  function playButtonLiquidSound(btn) {
    try {
      var nowPerf = performance.now();
      if (nowPerf - lastBtnSoundAt < 55) return;
      lastBtnSoundAt = nowPerf;
      if (!ensureAudio() || !masterBus) return;
      var t = audioCtx.currentTime + 0.004;
      var isPrimary = btn && (btn.id === "startGameBtn" || btn.id === "playAgainBtn");
      var jitter = 0.94 + Math.random() * 0.12;

      // Primary liquid surface bloop (upward Minnaert bubble chirp)
      var baseF = (isPrimary ? 260 : 320) * jitter;
      var topF = (isPrimary ? 620 : 590) * jitter;
      scheduleTone(masterBus, "sine", baseF, t, isPrimary ? 0.11 : 0.085, isPrimary ? 0.16 : 0.12, topF, null);

      // Soft watery surface touch noise
      scheduleNoiseBurst(masterBus, t, 0.038, 2100 * jitter, 1100 * jitter, 3.2, isPrimary ? 0.075 : 0.055);

      // Subtle second micro-droplet shimmer for primary CTA buttons
      if (isPrimary) {
        scheduleTone(masterBus, "sine", 540 * jitter, t + 0.045, 0.08, 0.08, 920 * jitter, null);
      }
    } catch (e) {}
  }

  // Realistic "Chapun" liquid drop & splash SE when dropping an Othello ink droplet
  function playDropSound(isSurge) {
    try {
      if (!ensureAudio() || !masterBus) return;
      var t = audioCtx.currentTime + 0.004;
      var jitter = 0.93 + Math.random() * 0.14;

      // 1. "Cha" — crisp liquid surface impact splash
      scheduleNoiseBurst(masterBus, t, isSurge ? 0.095 : 0.07, 2900 * jitter, 780 * jitter, 1.9, isSurge ? 0.18 : 0.13);

      // 2. "Pun" — signature upward Minnaert cavity bubble chirp
      var osc = audioCtx.createOscillator();
      var g = audioCtx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime((isSurge ? 195 : 225) * jitter, t + 0.006);
      osc.frequency.exponentialRampToValueAtTime((isSurge ? 640 : 590) * jitter, t + 0.078);
      osc.frequency.exponentialRampToValueAtTime((isSurge ? 440 : 470) * jitter, t + 0.165);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(isSurge ? 0.24 : 0.19, t + 0.016);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.19);
      osc.connect(g);
      g.connect(masterBus);
      osc.start(t);
      osc.stop(t + 0.21);

      // 3. Secondary rebound micro-droplet pips
      scheduleTone(masterBus, "sine", 680 * jitter, t + 0.055, 0.06, 0.065, 1140 * jitter, null);
      scheduleTone(masterBus, "sine", 860 * jitter, t + 0.098, 0.05, 0.045, 1360 * jitter, null);

      // 4. Liquid Surge bonus wave swell when sandwiching
      if (isSurge) {
        scheduleNoiseBurst(masterBus, t + 0.03, 0.24, 550, 1450, 1.5, 0.12);
        scheduleTone(masterBus, "triangle", 392.0, t + 0.04, 0.22, 0.08, 523.25, 1800);
        scheduleTone(masterBus, "sine", 587.33, t + 0.09, 0.24, 0.07, 783.99, null);
      }
    } catch (e) {}
  }

  // 9-Tier Victory Fanfare Matrix (strictly ascending by difficulty then board size)
  // 1: 6x6普通 -> 2: 8x8普通 -> 3: 10x10普通 -> 4: 6x6強者 -> 5: 8x8強者 -> 6: 10x10強者 -> 7: 6x6最強 -> 8: 8x8最強 -> 9: 10x10最強
  var VICTORY_TIER_MATRIX = {
    "6_1": 1,
    "8_1": 2,
    "10_1": 3,
    "6_2": 4,
    "8_2": 5,
    "10_2": 6,
    "6_3": 7,
    "8_3": 8,
    "10_3": 9
  };

  function getVictoryFanfareTier(size, diff, mode) {
    if (mode === "online") return 9;
    if (mode !== "cpu") {
      if (size === 6) return 3;
      if (size === 8) return 5;
      return 7;
    }
    var key = String(size) + "_" + String(diff === 4 ? 3 : diff);
    return VICTORY_TIER_MATRIX[key] || 1;
  }

  function playVictoryFanfare(size, diff, mode) {
    try {
      if (!ensureAudio() || !masterBus) return 0;
      var tier = getVictoryFanfareTier(size, diff, mode);
      var bus = createResultBus();
      if (!bus) return 0;
      var t = audioCtx.currentTime + 0.02;

      function addVoice(type, freq, startOffset, dur, peakGain, endFreq, filterFreq) {
        var n = scheduleTone(bus, type, freq, t + startOffset, dur, peakGain, endFreq, filterFreq);
        if (n) activeResultNodes.push(n);
      }
      function addDropSparkle(freq, startOffset, gain) {
        var n = scheduleTone(bus, "sine", freq * 0.72, t + startOffset, 0.14, gain || 0.06, freq * 1.18, null);
        if (n) activeResultNodes.push(n);
      }

      // Melodies & arrangements strictly escalating from Tier 1 (simplest) to Tier 9 (grandest)
      if (tier === 1) {
        // 6x6 Lv.1: Simple crisp 3-note triad chime
        addVoice("triangle", 523.25, 0.00, 0.24, 0.14, null, 2400);
        addVoice("triangle", 659.25, 0.15, 0.24, 0.15, null, 2600);
        addVoice("triangle", 783.99, 0.30, 0.55, 0.17, null, 2800);
        addDropSparkle(1046.5, 0.34, 0.045);
      } else if (tier === 2) {
        // 6x6 Lv.2: 4-note bright ascending arpeggio + sparkle
        var n2 = [523.25, 659.25, 783.99, 1046.5];
        for (var i2 = 0; i2 < n2.length; i2++) {
          addVoice("triangle", n2[i2], i2 * 0.13, i2 === 3 ? 0.68 : 0.24, 0.15, null, 2800);
        }
        addVoice("sine", 261.63, 0.39, 0.68, 0.10, null, null);
        addDropSparkle(1318.5, 0.44, 0.055);
      } else if (tier === 3) {
        // 8x8 Lv.1 (or 2P 6x6): Warm 4-note cadence with harmonic fifth
        var n3 = [523.25, 659.25, 783.99, 1046.5];
        for (var i3 = 0; i3 < n3.length; i3++) {
          var isLast3 = i3 === 3;
          addVoice("triangle", n3[i3], i3 * 0.14, isLast3 ? 0.85 : 0.26, 0.15, null, 3000);
          if (isLast3) {
            addVoice("sine", 659.25, i3 * 0.14, 0.85, 0.10, null, null);
            addVoice("sine", 261.63, i3 * 0.14, 0.85, 0.12, null, null);
          }
        }
        addDropSparkle(1046.5, 0.46, 0.055);
        addDropSparkle(1567.98, 0.58, 0.05);
      } else if (tier === 4) {
        // 6x6 Lv.3: 5-note triumphant phrase + bass & liquid glissando
        var n4 = [[523.25,0.00,0.20],[659.25,0.12,0.20],[783.99,0.24,0.22],[659.25,0.38,0.16],[1046.5,0.52,0.95]];
        for (var i4 = 0; i4 < n4.length; i4++) {
          addVoice("sawtooth", n4[i4][0], n4[i4][1], n4[i4][2], 0.085, null, 2200);
          addVoice("triangle", n4[i4][0], n4[i4][1], n4[i4][2], 0.12, null, 3200);
        }
        addVoice("sine", 261.63, 0.52, 0.95, 0.14, null, null);
        addVoice("triangle", 523.25, 0.52, 0.95, 0.10, null, 2000);
        addDropSparkle(1318.5, 0.58, 0.06);
        addDropSparkle(1567.98, 0.72, 0.055);
      } else if (tier === 5) {
        // 8x8 Lv.2 (or 2P 8x8): 6-note heroic fanfare + chordal pad + droplets
        var n5 = [[523.25,0.00,0.18],[523.25,0.14,0.14],[659.25,0.26,0.20],[783.99,0.40,0.24],[987.77,0.58,0.20],[1046.5,0.74,1.05]];
        for (var i5 = 0; i5 < n5.length; i5++) {
          addVoice("sawtooth", n5[i5][0], n5[i5][1], n5[i5][2], 0.09, null, 2400);
          addVoice("triangle", n5[i5][0], n5[i5][1], n5[i5][2], 0.12, null, 3400);
        }
        var ch5 = [261.63, 392.0, 659.25, 783.99];
        for (var c5 = 0; c5 < ch5.length; c5++) addVoice("sine", ch5[c5], 0.74, 1.05, 0.085, null, null);
        addDropSparkle(1046.5, 0.80, 0.06);
        addDropSparkle(1318.5, 0.92, 0.06);
        addDropSparkle(1567.98, 1.04, 0.055);
      } else if (tier === 6) {
        // 10x10 Lv.1: 6-note grand fanfare + fifth brass layer + rising liquid harp
        var n6 = [[523.25,0.00,0.20],[659.25,0.15,0.20],[783.99,0.30,0.24],[1046.5,0.48,0.22],[987.77,0.66,0.18],[1046.5,0.82,1.25]];
        for (var i6 = 0; i6 < n6.length; i6++) {
          addVoice("sawtooth", n6[i6][0], n6[i6][1], n6[i6][2], 0.095, null, 2600);
          addVoice("triangle", n6[i6][0] * 0.5, n6[i6][1], n6[i6][2], 0.09, null, 1800);
        }
        var ch6 = [130.81, 261.63, 392.0, 523.25, 659.25, 783.99];
        for (var c6 = 0; c6 < ch6.length; c6++) addVoice("triangle", ch6[c6], 0.82, 1.25, 0.075, null, 2400);
        var sp6 = [1046.5, 1318.5, 1567.98, 2093.0];
        for (var s6 = 0; s6 < sp6.length; s6++) addDropSparkle(sp6[s6], 0.88 + s6 * 0.11, 0.06);
      } else if (tier === 7) {
        // 8x8 Lv.3 (or 2P 10x10): 7-note brassy fanfare + lush choir pad + double cascade
        var n7 = [[523.25,0.00,0.15],[523.25,0.13,0.13],[523.25,0.25,0.15],[659.25,0.39,0.24],[783.99,0.58,0.26],[987.77,0.78,0.22],[1046.5,0.96,1.45]];
        for (var i7 = 0; i7 < n7.length; i7++) {
          addVoice("sawtooth", n7[i7][0], n7[i7][1], n7[i7][2], 0.10, null, 2800);
          addVoice("sawtooth", n7[i7][0] * 1.004, n7[i7][1], n7[i7][2], 0.07, null, 2500);
          addVoice("triangle", n7[i7][0] * 0.5, n7[i7][1], n7[i7][2], 0.09, null, 1800);
        }
        var ch7 = [130.81, 261.63, 329.63, 392.0, 523.25, 659.25, 783.99];
        for (var c7 = 0; c7 < ch7.length; c7++) addVoice("triangle", ch7[c7], 0.96, 1.45, 0.07, null, 2600);
        var sp7 = [1046.5, 1318.5, 1567.98, 1975.53, 2093.0];
        for (var s7 = 0; s7 < sp7.length; s7++) addDropSparkle(sp7[s7], 1.02 + s7 * 0.10, 0.065);
      } else if (tier === 8) {
        // 10x10 Lv.2: 8-note orchestral fanfare + sub-bass + liquid harp run
        var n8 = [
          [392.0,0.00,0.15],[523.25,0.14,0.16],[659.25,0.28,0.18],[783.99,0.44,0.24],
          [659.25,0.66,0.15],[783.99,0.80,0.20],[987.77,0.98,0.24],[1046.5,1.18,1.65]
        ];
        for (var i8 = 0; i8 < n8.length; i8++) {
          addVoice("sawtooth", n8[i8][0], n8[i8][1], n8[i8][2], 0.10, null, 3000);
          addVoice("sawtooth", n8[i8][0] * 1.005, n8[i8][1], n8[i8][2], 0.075, null, 2600);
          addVoice("triangle", n8[i8][0] * 0.5, n8[i8][1], n8[i8][2], 0.10, null, 1900);
        }
        addVoice("sine", 65.41, 1.18, 1.65, 0.16, null, null);
        var ch8 = [130.81, 196.0, 261.63, 329.63, 392.0, 523.25, 659.25, 783.99, 1046.5];
        for (var c8 = 0; c8 < ch8.length; c8++) addVoice("triangle", ch8[c8], 1.18, 1.65, 0.065, null, 2800);
        var sp8 = [783.99, 1046.5, 1318.5, 1567.98, 2093.0, 2637.02];
        for (var s8 = 0; s8 < sp8.length; s8++) addDropSparkle(sp8[s8], 1.24 + s8 * 0.10, 0.065);
        var sh8 = scheduleNoiseBurst(bus, t + 1.18, 0.35, 1400, 3600, 1.4, 0.07);
        if (sh8) activeResultNodes.push(sh8);
      } else {
        // Tier 9 (10x10 Lv.3 最強): MOST LUXURIOUS 3-stage Grand Liquid Symphony Fanfare!
        // Stage 1: Heraldic brass triplet call
        var st1 = [[523.25,0.00,0.12],[523.25,0.11,0.12],[523.25,0.22,0.14],[783.99,0.36,0.34]];
        for (var a = 0; a < st1.length; a++) {
          addVoice("sawtooth", st1[a][0], st1[a][1], st1[a][2], 0.11, null, 3200);
          addVoice("sawtooth", st1[a][0] * 0.996, st1[a][1], st1[a][2], 0.08, null, 2800);
          addVoice("triangle", st1[a][0] * 0.5, st1[a][1], st1[a][2], 0.11, null, 2000);
        }
        // Stage 2: Rising heroic modulation & ascending climax
        var st2 = [
          [659.25,0.70,0.16],[783.99,0.85,0.16],[880.00,1.00,0.18],
          [987.77,1.16,0.22],[1046.5,1.36,0.26],[1174.66,1.60,0.24],[1318.51,1.82,0.28]
        ];
        for (var b = 0; b < st2.length; b++) {
          addVoice("sawtooth", st2[b][0], st2[b][1], st2[b][2], 0.105, null, 3400);
          addVoice("sawtooth", st2[b][0] * 1.005, st2[b][1], st2[b][2], 0.08, null, 3000);
          addVoice("triangle", st2[b][0] * 0.5, st2[b][1], st2[b][2], 0.10, null, 2200);
          addDropSparkle(st2[b][0] * 2.0, st2[b][1] + 0.04, 0.05);
        }
        // Stage 3: Grand multi-octave finale chord + sub-bass + crystal water-bell cascade
        var finT = 2.08;
        // scheduleTone stops an oscillator 20 ms after its gain envelope.
        var finDur = mode === "online" ? 4 - finT - 0.02 : 1.85;
        addVoice("sine", 65.41, finT, finDur, 0.18, null, null);
        addVoice("sine", 130.81, finT, finDur, 0.14, null, null);
        var grandChord = [196.0, 261.63, 329.63, 392.0, 523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98];
        for (var gc = 0; gc < grandChord.length; gc++) {
          addVoice("sawtooth", grandChord[gc], finT, finDur, 0.055, null, 3600);
          addVoice("triangle", grandChord[gc] * 1.003, finT, finDur, 0.06, null, 4200);
        }
        var cascade = [1046.5, 1318.51, 1567.98, 2093.0, 2637.02, 3135.96, 2093.0, 2637.02, 3135.96, 4186.01];
        for (var cs = 0; cs < cascade.length; cs++) {
          addDropSparkle(cascade[cs], finT + 0.06 + cs * 0.10, 0.068);
        }
        var sh9 = scheduleNoiseBurst(bus, t + finT, 0.55, 1200, 4800, 1.2, 0.085);
        if (sh9) activeResultNodes.push(sh9);
      }
      return tier;
    } catch (e) {
      return 0;
    }
  }

  // Common descending / sinking sound for all defeats
  function playDefeatSound(mode) {
    try {
      if (!ensureAudio() || !masterBus) return;
      var bus = createResultBus();
      if (!bus) return;
      var t = audioCtx.currentTime + 0.02;

      function addDown(type, f1, f2, startOffset, dur, gain, filterF) {
        var n = scheduleTone(bus, type, f1, t + startOffset, dur, gain, f2, filterF);
        if (n) activeResultNodes.push(n);
      }

      if (mode === "online") {
        const steps = [523.25, 466.16, 415.30, 349.23, 311.13, 261.63, 196.00];
        steps.forEach((hz, i) => {
          const last = i === steps.length - 1;
          addDown("triangle", hz, hz * (last ? 0.84 : 0.98), i * 0.28,
            last ? 0.68 : 0.24, 0.16, 2000 - 180 * i);
        });
        return;
      }

      // Descending melancholic steps with downward pitch droop
      addDown("triangle", 392.00, 369.99, 0.00, 0.30, 0.16, 1400);
      addDown("triangle", 349.23, 329.63, 0.28, 0.32, 0.16, 1200);
      addDown("triangle", 311.13, 277.18, 0.58, 0.36, 0.16, 1000);
      // Deep sinking glide into water
      addDown("sine", 261.63, 110.00, 0.90, 0.95, 0.20, 750);
      addDown("triangle", 196.00, 82.41, 0.90, 0.95, 0.12, 600);
      // Muffled underwater bubble glug
      var glug = scheduleNoiseBurst(bus, t + 0.88, 0.45, 720, 190, 2.6, 0.11);
      if (glug) activeResultNodes.push(glug);
    } catch (e) {}
  }

  function playTurnAlert() {
    if (audioCtx?.state === "running" && masterBus)
      scheduleTone(masterBus, "sine", 880, audioCtx.currentTime, 0.10, 0.14, null, null);
  }

  // Soft balanced chime for draw
  function playDrawSound() {
    try {
      if (!ensureAudio() || !masterBus) return;
      var bus = createResultBus();
      if (!bus) return;
      var t = audioCtx.currentTime + 0.02;
      var n1 = scheduleTone(bus, "sine", 523.25, t, 0.35, 0.12, null, null);
      var n2 = scheduleTone(bus, "sine", 587.33, t + 0.18, 0.48, 0.12, null, null);
      if (n1) activeResultNodes.push(n1);
      if (n2) activeResultNodes.push(n2);
    } catch (e) {}
  }

  return {
    ensureAudio,
    stopResultAudio,
    playButtonLiquidSound,
    playDropSound,
    playVictoryFanfare,
    playDefeatSound,
    playDrawSound,
    playTurnAlert
  };
})();
