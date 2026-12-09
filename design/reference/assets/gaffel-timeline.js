/* gaffel. — 3D horizontal timeline band for the cooking mode (opskrift.html?kok=1)
   Reuses the existing three.js r149 UMD build in assets/. No network, no CDN.
   Duration-proportional horizontal segments with clear done / active / upcoming
   states, a gliding playhead marker, one-shot entrance choreography, and a
   matching flat SVG fallback under prefers-reduced-motion: reduce. */
(function () {
  'use strict';

  var MAX_DPR = 2;
  var CAMERA_FOV = 24;
  var TRACK_WORLD_W = 10.0;
  var SEG_H = 0.24;
  var SEG_D = 0.36;
  var ACTIVE_LIFT = 0.08;
  var BASE_UNSET_SEC = 180;
  var MIN_CLAMP_SEC = 120;
  var MAX_CLAMP_SEC = 1500;
  var DAY_FULL = {
    man: 'mandag',
    tir: 'tirsdag',
    ons: 'onsdag',
    tor: 'torsdag',
    fre: 'fredag',
    lor: 'lørdag',
    son: 'søndag'
  };

  var threePromise = null;

  function loadThree(src) {
    if (window.THREE) return Promise.resolve(window.THREE);
    if (threePromise) return threePromise;
    threePromise = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src || 'assets/three.min.js';
      s.async = true;
      s.onload = function () {
        if (window.THREE) resolve(window.THREE);
        else reject(new Error('THREE global missing after script load'));
      };
      s.onerror = function () {
        threePromise = null;
        reject(new Error('Failed to load three.min.js'));
      };
      document.head.appendChild(s);
    });
    return threePromise;
  }

  /* Read a CSS duration custom property in milliseconds (e.g. "320ms" or "0.32s"). */
  function readMs(varName, fallback) {
    try {
      var raw = window.getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
      if (!raw) return fallback;
      if (raw.slice(-2) === 'ms') {
        var ms = parseFloat(raw);
        return isFinite(ms) && ms > 0 ? ms : fallback;
      }
      if (raw.slice(-1) === 's') {
        var sec = parseFloat(raw);
        return isFinite(sec) && sec > 0 ? sec * 1000 : fallback;
      }
      var num = parseFloat(raw);
      return isFinite(num) && num > 0 ? num : fallback;
    } catch (_) {
      return fallback;
    }
  }

  /* Exact cubic-bezier(.16, 1, .3, 1) evaluator matching --ease-out in gaffel.css. */
  function easeOutToken(x) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    var p1x = 0.16, p1y = 1.0, p2x = 0.30, p2y = 1.0;
    var lo = 0, hi = 1, u = x;
    for (var i = 0; i < 12; i++) {
      u = (lo + hi) * 0.5;
      var inv = 1 - u;
      var bx = 3 * inv * inv * u * p1x + 3 * inv * u * u * p2x + u * u * u;
      if (bx < x) lo = u;
      else hi = u;
    }
    var inv2 = 1 - u;
    return 3 * inv2 * inv2 * u * p1y + 3 * inv2 * u * u * p2y + u * u * u;
  }

  /* Resolve a CSS custom property into a THREE.Color without any colour literals in JS. */
  function tokenColor(THREE, name) {
    var value = window.getComputedStyle(document.documentElement).getPropertyValue('--' + name).trim();
    if (!value) return null;
    var probe = document.createElement('span');
    probe.style.display = 'none';
    probe.style.color = value;
    if (!probe.style.color) return null;
    document.body.appendChild(probe);
    var resolved = window.getComputedStyle(probe).color;
    document.body.removeChild(probe);
    var color = new THREE.Color();
    try { color.setStyle(resolved); } catch (_) { return null; }
    return color;
  }

  /* Look up active recipe step durations from window.Gaffel when mount() is called
     with a numeric stepCount, keeping the existing call-site contract intact. */
  function resolveStepDurations(stepsArg, count) {
    var rawSecs = [];
    var i;

    if (Array.isArray(stepsArg) && stepsArg.length === count) {
      for (i = 0; i < count; i++) {
        var item = stepsArg[i];
        var v = (item && typeof item === 'object') ? Number(item.timerSec) : Number(item);
        rawSecs.push(isFinite(v) && v > 0 ? v : 0);
      }
      return rawSecs;
    }

    try {
      var G = window.Gaffel;
      if (G && Array.isArray(G.DISHES)) {
        var qs = new URLSearchParams(window.location.search);
        var dayParam = (qs.get('dag') || '').trim().toLowerCase();
        var dish = null;
        if (dayParam) {
          for (i = 0; i < G.DISHES.length; i++) {
            var d = G.DISHES[i];
            if (d.key === dayParam || d.day.toLowerCase() === dayParam || DAY_FULL[d.key] === dayParam) {
              dish = d;
              break;
            }
          }
        }
        var rec = dish ? (G.dayRecipe(dish) || G.recipeById(dish.def)) : null;
        var draft = null;
        if (rec) {
          if (G.coach && typeof G.coach.draft === 'function') draft = G.coach.draft(rec.id);
          if (!draft && typeof G.recipeDraft === 'function') draft = G.recipeDraft(rec.id);
          if (!draft && typeof G.synthesizeDraft === 'function') draft = G.synthesizeDraft(rec.id);
        }
        if (draft && Array.isArray(draft.steps) && draft.steps.length === count) {
          for (i = 0; i < count; i++) {
            var sec = Number(draft.steps[i] && draft.steps[i].timerSec);
            rawSecs.push(isFinite(sec) && sec > 0 ? sec : 0);
          }
          return rawSecs;
        }
      }
    } catch (_) {}

    for (i = 0; i < count; i++) rawSecs.push(0);
    return rawSecs;
  }

  /* Compute normalized duration shares with a minimum visibility floor so every
     step remains legible at 320 px while longer steps clearly occupy more width. */
  function computeShares(rawSecs) {
    var n = rawSecs.length;
    if (!(n > 0)) return [];
    var weights = [];
    var total = 0;
    var i;
    for (i = 0; i < n; i++) {
      var sec = Number(rawSecs[i]);
      var eff = (isFinite(sec) && sec > 0) ? sec : BASE_UNSET_SEC;
      eff = Math.max(MIN_CLAMP_SEC, Math.min(MAX_CLAMP_SEC, eff));
      weights.push(eff);
      total += eff;
    }
    if (!(total > 0)) total = n * BASE_UNSET_SEC;

    var minShare = Math.min(0.11, 0.55 / n);
    var shares = [];
    var sum = 0;
    for (i = 0; i < n; i++) {
      var sh = Math.max(minShare, weights[i] / total);
      shares.push(sh);
      sum += sh;
    }
    for (i = 0; i < n; i++) {
      shares[i] = shares[i] / sum;
    }
    return shares;
  }

  /* Compute horizontal segment positions across a total span with a given gap. */
  function computeLayout(shares, totalSpan, gap) {
    var n = shares.length;
    var safeGap = Math.max(0, Math.min(gap, (totalSpan * 0.25) / Math.max(1, n - 1)));
    var usable = Math.max(0.1, totalSpan - safeGap * Math.max(0, n - 1));
    var cursor = -totalSpan * 0.5;
    var out = [];
    for (var i = 0; i < n; i++) {
      var w = shares[i] * usable;
      out.push({
        i: i,
        startX: cursor,
        endX: cursor + w,
        cx: cursor + w * 0.5,
        width: w,
        share: shares[i]
      });
      cursor += w + safeGap;
    }
    return out;
  }

  /* Flat SVG timeline for prefers-reduced-motion: reduce (and WebGL fallback).
     Uses the exact same duration-proportional segment widths and CSS tokens. */
  function buildStaticSvg(shares, activeIndex, containerW) {
    var viewW = 640;
    var viewH = 84;
    var padX = containerW <= 360 ? 6 : 12;
    var gap = containerW <= 360 ? 6 : 10;
    var span = viewW - padX * 2;
    var layout = computeLayout(shares, span, gap);
    var trackY = 46;
    var barH = 12;
    var activeBarH = 16;
    var rx = 4;

    var parts = [
      '<svg class="cook__band-svg" viewBox="0 0 ' + viewW + ' ' + viewH + '" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">',
      '<rect x="' + padX + '" y="' + (trackY + 4) + '" width="' + span + '" height="4" rx="2" fill="var(--chalk)" fill-opacity="0.12"/>'
    ];

    var activeSeg = null;
    for (var i = 0; i < layout.length; i++) {
      var seg = layout[i];
      var x = (seg.startX + viewW * 0.5);
      var w = Math.max(4, seg.width);
      var xStr = x.toFixed(1);
      var wStr = w.toFixed(1);
      if (i < activeIndex) {
        parts.push(
          '<rect x="' + xStr + '" y="' + trackY + '" width="' + wStr + '" height="' + barH + '" rx="' + rx + '" fill="var(--terra)" fill-opacity="0.82"/>'
        );
      } else if (i === activeIndex) {
        activeSeg = { x: x, w: w, cx: x + w * 0.5 };
        parts.push(
          '<rect x="' + xStr + '" y="' + (trackY - 2) + '" width="' + wStr + '" height="' + activeBarH + '" rx="' + rx + '" fill="var(--terra)"/>' +
          '<rect x="' + xStr + '" y="' + (trackY - 2) + '" width="' + wStr + '" height="3.5" rx="1.75" fill="var(--chalk)" fill-opacity="0.92"/>'
        );
      } else {
        parts.push(
          '<rect x="' + xStr + '" y="' + trackY + '" width="' + wStr + '" height="' + barH + '" rx="' + rx + '" fill="var(--chalk)" fill-opacity="0.22"/>'
        );
      }
    }

    if (activeSeg) {
      var mx = activeSeg.cx.toFixed(1);
      parts.push(
        '<line x1="' + mx + '" y1="16" x2="' + mx + '" y2="' + (trackY - 6) + '" stroke="var(--chalk)" stroke-width="2" stroke-linecap="round" stroke-opacity="0.88"/>' +
        '<polygon points="' + mx + ',' + (trackY - 5) + ' ' + (activeSeg.cx - 6).toFixed(1) + ',26 ' + (activeSeg.cx + 6).toFixed(1) + ',26" fill="var(--terra)"/>' +
        '<circle cx="' + mx + '" cy="16" r="3.5" fill="var(--chalk)"/>'
      );
    }

    parts.push('</svg>');
    return parts.join('');
  }

  function mount(container, steps, opts) {
    if (!container) return null;
    opts = opts || {};
    var count = typeof steps === 'number' ? steps : (steps ? steps.length : 0);
    if (!(count > 1)) return null;

    var mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    var threeSrc = opts.threeSrc || 'assets/three.min.js';
    var rawSecs = resolveStepDurations(steps, count);
    var shares = computeShares(rawSecs);

    var DUR_MARKER = readMs('--dur-2', 200);
    var DUR_FILL = readMs('--dur-3', 320);
    var STAGGER_MS = readMs('--stagger', 60);

    var state = {
      mode: 'idle',
      disposed: false,
      running: false,
      inViewport: true,
      frameCount: 0,
      buildMs: 0,
      triangles: 0,
      drawCalls: 0,
      pixelRatio: 1,
      index: 0,
      introDone: false
    };

    var renderer = null;
    var camera = null;
    var scene = null;
    var segItems = [];
    var layout = [];
    var railMesh = null;
    var markerGroup = null;
    var colours = null;
    var canvas = null;
    var rafId = 0;
    var io = null;
    var ro = null;
    var size = { w: 0, h: 0 };

    /* Active animation tracks: either 'intro' (mount choreography) or 'step' (step transition). */
    var anim = {
      kind: 'none',
      start: null,
      markerFromX: 0,
      markerToX: 0,
      segTransitions: null
    };

    function currentGapForWidth(pxW) {
      if (pxW <= 340) return 0.12;
      if (pxW <= 420) return 0.16;
      return 0.22;
    }

    function renderStaticSvg() {
      stopLoop();
      teardownWebGL();
      var rect = container.getBoundingClientRect();
      var w = Math.max(240, Math.round(rect.width || 320));
      var h = Math.max(64, Math.round(rect.height || 96));
      size.w = w;
      size.h = h;
      layout = computeLayout(shares, TRACK_WORLD_W, currentGapForWidth(w));
      container.dataset.mode = 'svg';
      container.innerHTML = buildStaticSvg(shares, state.index, w);
      state.mode = 'svg';
      state.triangles = 0;
      state.drawCalls = 0;
    }

    function canRender() {
      return !state.disposed && state.mode === 'webgl' && state.inViewport && !document.hidden && !mq.matches;
    }

    function renderOnce() {
      if (!renderer || !scene || !camera) return;
      renderer.render(scene, camera);
      state.triangles = renderer.info.render.triangles;
      state.drawCalls = renderer.info.render.calls;
      state.frameCount += 1;
    }

    function stopLoop() {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      state.running = false;
    }

    function targetForSeg(k, activeIdx) {
      if (k < activeIdx) {
        return { fillScale: 1, fillOpacity: 0.84, shellOpacity: 0.18, crestOpacity: 0, liftY: 0 };
      }
      if (k === activeIdx) {
        return { fillScale: 1, fillOpacity: 0.96, shellOpacity: 0.26, crestOpacity: 0.94, liftY: ACTIVE_LIFT };
      }
      return { fillScale: 0.001, fillOpacity: 0, shellOpacity: 0.20, crestOpacity: 0, liftY: 0 };
    }

    function applySegVisual(item, v) {
      item.root.position.y = v.liftY;
      item.shellMat.opacity = v.shellOpacity;
      item.fill.scale.x = Math.max(0.001, v.fillScale);
      item.fill.visible = v.fillScale > 0.004 && v.fillOpacity > 0.01;
      item.fillMat.opacity = v.fillOpacity;
      item.crest.visible = v.crestOpacity > 0.01;
      item.crestMat.opacity = v.crestOpacity;
    }

    function snapToCurrentState() {
      for (var k = 0; k < segItems.length; k++) {
        segItems[k].root.scale.set(1, 1, 1);
        applySegVisual(segItems[k], targetForSeg(k, state.index));
      }
      if (markerGroup && layout[state.index]) {
        markerGroup.visible = true;
        markerGroup.position.set(layout[state.index].cx, SEG_H * 0.5 + ACTIVE_LIFT + 0.04, 0);
        markerGroup.scale.set(1, 1, 1);
      }
      anim.kind = 'none';
      anim.segTransitions = null;
      state.introDone = true;
    }

    function frameCamera(w, h) {
      if (!camera) return;
      var aspect = w / Math.max(1, h);
      camera.fov = CAMERA_FOV;
      camera.aspect = aspect;
      var vFovRad = CAMERA_FOV * Math.PI / 180;
      var hFovRad = 2 * Math.atan(Math.tan(vFovRad * 0.5) * aspect);
      /* Fit full horizontal track width cleanly inside viewport with breathing room,
         never clipping at 320 px, 390 px, 768 px, or 1280 px. */
      var marginFactor = w <= 360 ? 1.06 : 1.09;
      var distForW = ((TRACK_WORLD_W * 0.5) * marginFactor) / Math.max(0.08, Math.tan(hFovRad * 0.5));
      var distForH = 0.82 / Math.max(0.08, Math.tan(vFovRad * 0.5));
      var dist = Math.max(distForW, distForH);
      var elev = 17 * Math.PI / 180;
      camera.position.set(0, dist * Math.sin(elev) + 0.16, dist * Math.cos(elev));
      camera.lookAt(0, 0.12, 0);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
    }

    function rebuildSegmentGeometry() {
      if (!scene || !segItems.length) return;
      var gap = currentGapForWidth(size.w);
      layout = computeLayout(shares, TRACK_WORLD_W, gap);
      for (var k = 0; k < segItems.length; k++) {
        var seg = layout[k];
        var item = segItems[k];
        item.root.position.x = seg.startX;
        /* Unit-width base geometry scaled to seg.width so resize never reallocates GPU buffers. */
        item.shell.scale.x = seg.width;
        item.shell.position.x = seg.width * 0.5;
        item.fillWrap.scale.x = seg.width;
        item.crest.scale.x = seg.width;
        item.crest.position.x = seg.width * 0.5;
      }
      if (markerGroup && layout[state.index] && anim.kind === 'none') {
        markerGroup.position.x = layout[state.index].cx;
      }
    }

    function tick(now) {
      rafId = 0;
      if (!canRender()) {
        state.running = false;
        return;
      }
      if (anim.start === null) anim.start = now;
      var elapsed = now - anim.start;

      if (anim.kind === 'intro') {
        var lastSegEnd = (count - 1) * STAGGER_MS + DUR_FILL;
        var totalDur = lastSegEnd + DUR_MARKER;
        for (var k = 0; k < segItems.length; k++) {
          var item = segItems[k];
          var segT = (elapsed - k * STAGGER_MS) / DUR_FILL;
          var e = easeOutToken(segT);
          item.root.scale.x = Math.max(0.001, e);
          item.root.scale.y = 0.4 + 0.6 * e;
          var tgt = targetForSeg(k, state.index);
          applySegVisual(item, {
            fillScale: tgt.fillScale,
            fillOpacity: tgt.fillOpacity * e,
            shellOpacity: tgt.shellOpacity * e,
            crestOpacity: tgt.crestOpacity * e,
            liftY: tgt.liftY * e
          });
        }

        if (markerGroup && layout[state.index]) {
          var mkT = (elapsed - lastSegEnd) / DUR_MARKER;
          if (mkT <= 0) {
            markerGroup.visible = false;
          } else {
            var me = easeOutToken(mkT);
            markerGroup.visible = true;
            markerGroup.position.x = layout[state.index].cx;
            markerGroup.position.y = SEG_H * 0.5 + ACTIVE_LIFT + 0.04 + (1 - me) * 0.42;
            markerGroup.scale.setScalar(0.65 + 0.35 * me);
          }
        }

        renderOnce();
        if (elapsed < totalDur) {
          state.running = true;
          rafId = window.requestAnimationFrame(tick);
        } else {
          snapToCurrentState();
          renderOnce();
          state.running = false;
        }
        return;
      }

      if (anim.kind === 'step') {
        var markerT = Math.min(1, Math.max(0, elapsed / DUR_MARKER));
        var fillT = Math.min(1, Math.max(0, elapsed / DUR_FILL));
        var mEase = easeOutToken(markerT);
        var fEase = easeOutToken(fillT);

        if (markerGroup) {
          markerGroup.visible = true;
          markerGroup.position.x = anim.markerFromX + (anim.markerToX - anim.markerFromX) * mEase;
          markerGroup.position.y = SEG_H * 0.5 + ACTIVE_LIFT + 0.04;
          markerGroup.scale.set(1, 1, 1);
        }

        if (anim.segTransitions) {
          for (var s = 0; s < anim.segTransitions.length; s++) {
            var tr = anim.segTransitions[s];
            applySegVisual(tr.item, {
              fillScale: tr.from.fillScale + (tr.to.fillScale - tr.from.fillScale) * fEase,
              fillOpacity: tr.from.fillOpacity + (tr.to.fillOpacity - tr.from.fillOpacity) * fEase,
              shellOpacity: tr.from.shellOpacity + (tr.to.shellOpacity - tr.from.shellOpacity) * fEase,
              crestOpacity: tr.from.crestOpacity + (tr.to.crestOpacity - tr.from.crestOpacity) * fEase,
              liftY: tr.from.liftY + (tr.to.liftY - tr.from.liftY) * fEase
            });
          }
        }

        renderOnce();
        if (elapsed < Math.max(DUR_MARKER, DUR_FILL)) {
          state.running = true;
          rafId = window.requestAnimationFrame(tick);
        } else {
          snapToCurrentState();
          renderOnce();
          state.running = false;
        }
        return;
      }

      state.running = false;
    }

    function startLoop() {
      if (rafId || !canRender()) return;
      state.running = true;
      rafId = window.requestAnimationFrame(tick);
    }

    function startIntro() {
      if (!canRender()) {
        snapToCurrentState();
        renderOnce();
        return;
      }
      anim.kind = 'intro';
      anim.start = null;
      anim.segTransitions = null;
      if (markerGroup) markerGroup.visible = false;
      startLoop();
    }

    function setStep(index, immediate) {
      if (state.disposed) return;
      var target = Number(index);
      if (!isFinite(target)) return;
      target = Math.max(0, Math.min(count - 1, Math.round(target)));
      var prevIndex = state.index;
      state.index = target;

      if (state.mode === 'svg') {
        renderStaticSvg();
        return;
      }

      /* If WebGL is still booting or running initial mount intro, keep the new target
         index so the intro lands cleanly on the right step without cutting it short. */
      if (state.mode !== 'webgl' || !segItems.length) return;
      if (immediate && !state.introDone && anim.kind === 'intro') return;

      if (immediate || !canRender() || prevIndex === target) {
        snapToCurrentState();
        if (canRender()) renderOnce();
        return;
      }

      var transitions = [];
      for (var k = 0; k < segItems.length; k++) {
        var item = segItems[k];
        var current = {
          fillScale: item.fill.visible ? item.fill.scale.x : 0.001,
          fillOpacity: item.fillMat.opacity,
          shellOpacity: item.shellMat.opacity,
          crestOpacity: item.crest.visible ? item.crestMat.opacity : 0,
          liftY: item.root.position.y
        };
        transitions.push({
          item: item,
          from: current,
          to: targetForSeg(k, target)
        });
      }

      anim.kind = 'step';
      anim.start = null;
      anim.markerFromX = markerGroup ? markerGroup.position.x : (layout[prevIndex] ? layout[prevIndex].cx : 0);
      anim.markerToX = layout[target] ? layout[target].cx : 0;
      anim.segTransitions = transitions;
      state.introDone = true;
      startLoop();
    }

    function resize() {
      if (state.disposed) return;
      var rect = container.getBoundingClientRect();
      var w = Math.max(240, Math.round(rect.width || 320));
      var h = Math.max(64, Math.round(rect.height || 96));
      size.w = w;
      size.h = h;

      if (state.mode === 'svg') {
        renderStaticSvg();
        return;
      }
      if (!renderer || !camera) return;
      var dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      if (renderer.getPixelRatio() !== dpr) renderer.setPixelRatio(dpr);
      state.pixelRatio = renderer.getPixelRatio();
      rebuildSegmentGeometry();
      frameCamera(w, h);
      renderer.setSize(w, h, false);
      renderOnce();
    }

    function buildScene(THREE) {
      var chalk = tokenColor(THREE, 'chalk') || new THREE.Color(1, 1, 1);
      var paper = tokenColor(THREE, 'paper') || chalk.clone();
      var terra = tokenColor(THREE, 'terra') || chalk.clone();
      var clay = tokenColor(THREE, 'clay') || terra.clone();
      colours = { chalk: chalk, paper: paper, terra: terra, clay: clay };

      var nextScene = new THREE.Scene();

      var ambient = new THREE.AmbientLight(chalk, 0.72);
      nextScene.add(ambient);

      var keyLight = new THREE.DirectionalLight(paper, 0.55);
      keyLight.position.set(2.4, 5.5, 4.2);
      nextScene.add(keyLight);

      /* Continuous subtle baseline rail beneath all segments */
      var railGeo = new THREE.BoxGeometry(TRACK_WORLD_W + 0.14, 0.045, SEG_D + 0.10);
      var railMat = new THREE.MeshBasicMaterial({
        color: chalk.clone(),
        transparent: true,
        opacity: 0.11,
        depthWrite: false
      });
      railMesh = new THREE.Mesh(railGeo, railMat);
      railMesh.position.set(0, -SEG_H * 0.5 - 0.03, 0);
      nextScene.add(railMesh);

      /* Unit-width geometries scaled per segment so resize is allocation-free */
      var unitShellGeo = new THREE.BoxGeometry(1, SEG_H, SEG_D);
      var unitFillGeo = new THREE.BoxGeometry(1, SEG_H + 0.014, SEG_D + 0.016);
      /* Shift fill geometry pivot to x=0 (left edge) so fill.scale.x grows left-to-right */
      unitFillGeo.translate(0.5, 0, 0);
      var unitCrestGeo = new THREE.BoxGeometry(1, 0.048, SEG_D + 0.024);

      segItems = [];
      for (var k = 0; k < count; k++) {
        var root = new THREE.Group();

        var shellMat = new THREE.MeshStandardMaterial({
          color: chalk.clone(),
          roughness: 0.72,
          metalness: 0.02,
          transparent: true,
          opacity: 0.20,
          depthWrite: false
        });
        var shell = new THREE.Mesh(unitShellGeo, shellMat);
        shell.renderOrder = 1;
        root.add(shell);

        var fillWrap = new THREE.Group();
        var fillMat = new THREE.MeshStandardMaterial({
          color: terra.clone(),
          roughness: 0.52,
          metalness: 0.02,
          transparent: true,
          opacity: 0.88
        });
        var fill = new THREE.Mesh(unitFillGeo, fillMat);
        fill.renderOrder = 2;
        fillWrap.add(fill);
        root.add(fillWrap);

        var crestMat = new THREE.MeshBasicMaterial({
          color: chalk.clone(),
          transparent: true,
          opacity: 0,
          depthWrite: false
        });
        var crest = new THREE.Mesh(unitCrestGeo, crestMat);
        crest.position.y = SEG_H * 0.5 + 0.026;
        crest.renderOrder = 3;
        root.add(crest);

        nextScene.add(root);
        segItems.push({
          root: root,
          shell: shell,
          shellMat: shellMat,
          fillWrap: fillWrap,
          fill: fill,
          fillMat: fillMat,
          crest: crest,
          crestMat: crestMat
        });
      }

      /* 3D playhead marker hovering above the active segment */
      markerGroup = new THREE.Group();

      var tipGeo = new THREE.ConeGeometry(0.125, 0.22, 4);
      tipGeo.rotateX(Math.PI);
      var tipMat = new THREE.MeshStandardMaterial({
        color: terra.clone(),
        roughness: 0.42,
        metalness: 0.04
      });
      var tip = new THREE.Mesh(tipGeo, tipMat);
      tip.position.y = 0.14;
      tip.renderOrder = 4;
      markerGroup.add(tip);

      var stemGeo = new THREE.CylinderGeometry(0.026, 0.026, 0.34, 8);
      var stemMat = new THREE.MeshBasicMaterial({ color: chalk.clone() });
      var stem = new THREE.Mesh(stemGeo, stemMat);
      stem.position.y = 0.40;
      stem.renderOrder = 4;
      markerGroup.add(stem);

      var crownGeo = new THREE.SphereGeometry(0.068, 12, 10);
      var crownMat = new THREE.MeshBasicMaterial({ color: chalk.clone() });
      var crown = new THREE.Mesh(crownGeo, crownMat);
      crown.position.y = 0.58;
      crown.renderOrder = 4;
      markerGroup.add(crown);

      markerGroup.visible = false;
      nextScene.add(markerGroup);

      return nextScene;
    }

    function teardownWebGL() {
      stopLoop();
      if (scene) {
        var seenGeo = [];
        var seenMat = [];
        scene.traverse(function (obj) {
          if (obj.geometry && seenGeo.indexOf(obj.geometry) === -1) {
            seenGeo.push(obj.geometry);
            obj.geometry.dispose();
          }
          if (obj.material && seenMat.indexOf(obj.material) === -1) {
            seenMat.push(obj.material);
            obj.material.dispose();
          }
        });
      }
      scene = null;
      segItems = [];
      railMesh = null;
      markerGroup = null;
      if (renderer) {
        renderer.dispose();
        renderer = null;
      }
      if (canvas && canvas.parentNode) canvas.parentNode.removeChild(canvas);
      canvas = null;
      camera = null;
      state.triangles = 0;
      state.drawCalls = 0;
    }

    function bootWebGL() {
      loadThree(threeSrc).then(function (THREE) {
        if (state.disposed || mq.matches || !container.isConnected) return;
        var t0 = performance.now();
        var nextCanvas = document.createElement('canvas');
        nextCanvas.setAttribute('aria-hidden', 'true');

        var nextRenderer = null;
        try {
          nextRenderer = new THREE.WebGLRenderer({
            canvas: nextCanvas,
            antialias: true,
            alpha: true,
            powerPreference: 'low-power'
          });
        } catch (_) {
          renderStaticSvg();
          return;
        }
        if (!nextRenderer || !nextRenderer.getContext()) {
          if (nextRenderer) nextRenderer.dispose();
          renderStaticSvg();
          return;
        }

        nextRenderer.shadowMap.enabled = false;
        nextRenderer.setClearAlpha(0);
        nextRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_DPR));

        var rect = container.getBoundingClientRect();
        var w = Math.max(240, Math.round(rect.width || 320));
        var h = Math.max(64, Math.round(rect.height || 96));
        size.w = w;
        size.h = h;

        var nextCamera = new THREE.PerspectiveCamera(CAMERA_FOV, w / h, 0.1, 60);
        var nextScene = buildScene(THREE);

        renderer = nextRenderer;
        camera = nextCamera;
        scene = nextScene;
        canvas = nextCanvas;
        state.pixelRatio = renderer.getPixelRatio();
        state.mode = 'webgl';
        container.dataset.mode = 'webgl';

        rebuildSegmentGeometry();
        frameCamera(w, h);
        renderer.setSize(w, h, false);

        container.innerHTML = '';
        container.appendChild(canvas);
        state.buildMs = Math.round((performance.now() - t0) * 100) / 100;

        if ('IntersectionObserver' in window) {
          io = new IntersectionObserver(function (entries) {
            for (var i = 0; i < entries.length; i++) {
              if (entries[i].target !== container) continue;
              state.inViewport = entries[i].isIntersecting;
              if (!state.inViewport) {
                stopLoop();
                if (anim.kind !== 'none') snapToCurrentState();
                renderOnce();
              }
            }
          }, { threshold: 0 });
          io.observe(container);
        }

        startIntro();
      }).catch(function () {
        if (!state.disposed) renderStaticSvg();
      });
    }

    function onVisibilityChange() {
      if (state.disposed) return;
      if (!document.hidden && state.mode === 'webgl') resize();
    }

    function onReducedMotionChange() {
      if (state.disposed) return;
      if (mq.matches) {
        renderStaticSvg();
      } else {
        bootWebGL();
      }
    }

    document.addEventListener('visibilitychange', onVisibilityChange);
    if (mq.addEventListener) mq.addEventListener('change', onReducedMotionChange);
    else if (mq.addListener) mq.addListener(onReducedMotionChange);

    if ('ResizeObserver' in window) {
      ro = new ResizeObserver(function () { resize(); });
      ro.observe(container);
    } else {
      window.addEventListener('resize', resize);
    }

    function destroy() {
      if (state.disposed) return;
      state.disposed = true;
      if (io) { io.disconnect(); io = null; }
      if (ro) { ro.disconnect(); ro = null; }
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (mq.removeEventListener) mq.removeEventListener('change', onReducedMotionChange);
      else if (mq.removeListener) mq.removeListener(onReducedMotionChange);
      teardownWebGL();
      container.innerHTML = '';
      if (container.dataset) delete container.dataset.mode;
      state.mode = 'idle';
      if (window.GaffelTimeline && window.GaffelTimeline.current === handle) {
        window.GaffelTimeline.current = null;
      }
    }

    /* Projected screen geometry of every segment for deterministic measurement */
    function markers() {
      if (!layout.length) return [];
      var out = [];
      var k;
      if (state.mode === 'webgl' && camera && window.THREE) {
        var THREE = window.THREE;
        var v = new THREE.Vector3();
        function px(x, y, z) {
          v.set(x, y, z).project(camera);
          return { x: (v.x * 0.5 + 0.5) * size.w, y: (-v.y * 0.5 + 0.5) * size.h };
        }
        for (k = 0; k < layout.length; k++) {
          var seg = layout[k];
          var lift = k === state.index ? ACTIVE_LIFT : 0;
          var left = px(seg.startX, lift + SEG_H * 0.5, 0);
          var right = px(seg.endX, lift + SEG_H * 0.5, 0);
          var top = px(seg.cx, lift + SEG_H * 0.5, -SEG_D * 0.5);
          var bot = px(seg.cx, lift - SEG_H * 0.5, SEG_D * 0.5);
          out.push({
            i: k,
            w: Math.round(Math.abs(right.x - left.x) * 10) / 10,
            h: Math.round(Math.abs(bot.y - top.y) * 10) / 10,
            cx: Math.round((left.x + right.x) * 0.5 * 10) / 10,
            cy: Math.round((top.y + bot.y) * 0.5 * 10) / 10,
            top: Math.round(Math.min(top.y, bot.y) * 10) / 10,
            bottom: Math.round(Math.max(top.y, bot.y) * 10) / 10,
            share: Math.round(seg.share * 1000) / 1000,
            sec: rawSecs[k],
            state: k < state.index ? 'done' : (k === state.index ? 'now' : 'next')
          });
        }
        return out;
      }

      /* SVG / fallback layout metrics */
      for (k = 0; k < layout.length; k++) {
        var s = layout[k];
        out.push({
          i: k,
          w: Math.round(s.share * size.w * 10) / 10,
          h: 14,
          cx: Math.round(((s.cx + TRACK_WORLD_W * 0.5) / TRACK_WORLD_W) * size.w * 10) / 10,
          cy: Math.round(size.h * 0.55 * 10) / 10,
          share: Math.round(s.share * 1000) / 1000,
          sec: rawSecs[k],
          state: k < state.index ? 'done' : (k === state.index ? 'now' : 'next')
        });
      }
      return out;
    }

    var handle = {
      setStep: setStep,
      markers: markers,
      stats: function () {
        return {
          mode: state.mode,
          running: state.running,
          inViewport: state.inViewport,
          hidden: document.hidden,
          frameCount: state.frameCount,
          buildMs: state.buildMs,
          triangles: state.triangles,
          drawCalls: state.drawCalls,
          pixelRatio: state.pixelRatio,
          index: state.index,
          segments: count,
          shares: shares.slice(),
          size: { w: size.w, h: size.h },
          markers: markers()
        };
      },
      destroy: destroy
    };

    window.GaffelTimeline.current = handle;

    if (mq.matches) {
      renderStaticSvg();
    } else {
      bootWebGL();
    }

    return handle;
  }

  window.GaffelTimeline = { mount: mount, current: null };
})();
