/* gaffel. — 3D plate and ingredients for the empty week state (index.html)
   Pure decoration: no pointer handlers, no continuous loop. Rotates once
   (--dur-4, --ease-out) on viewport entry and settles to rest. Under
   prefers-reduced-motion: reduce, renders the static SVG directly. */
(function () {
  'use strict';

  var MAX_DPR = 2;
  var REST_ANGLE = 0.34;
  var threePromise = null;

  var TOKEN_NAMES = [
    'chalk', 'paper', 'espresso', 'ink', 'ink-2',
    'terra', 'clay', 'sage', 'ochre', 'ochre-ink', 'blue',
    'terra-tint', 'sage-tint', 'ochre-tint', 'blue-tint', 'clay-tint'
  ];

  function readPalette() {
    var cs = window.getComputedStyle(document.documentElement);
    var out = {};
    for (var i = 0; i < TOKEN_NAMES.length; i++) {
      var k = TOKEN_NAMES[i];
      out[k] = cs.getPropertyValue('--' + k).trim();
    }
    return out;
  }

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

  /* Exact cubic-bezier(.16, 1, .3, 1) matching --ease-out in gaffel.css */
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

  function staticSvgMarkup() {
    /* Uses the exact CSS custom properties from :root; zero hex literals in JS */
    return (
      '<svg class="dishes__plate-svg" viewBox="0 0 360 270" aria-hidden="true" focusable="false">' +
        '<ellipse cx="186" cy="184" rx="134" ry="62" fill="var(--espresso)" fill-opacity="0.12"/>' +
        '<ellipse cx="184" cy="181" rx="112" ry="50" fill="var(--espresso)" fill-opacity="0.10"/>' +
        '<ellipse cx="180" cy="166" rx="132" ry="62" fill="var(--chalk)" stroke="var(--ink-2)" stroke-opacity="0.28" stroke-width="1.5"/>' +
        '<ellipse cx="180" cy="160" rx="128" ry="58" fill="var(--paper)"/>' +
        '<ellipse cx="180" cy="160" rx="115" ry="51" fill="none" stroke="var(--terra)" stroke-width="2.5" stroke-opacity="0.88"/>' +
        '<ellipse cx="180" cy="162" rx="94" ry="41" fill="var(--chalk)" fill-opacity="0.55"/>' +
        /* Cream carton (back-left: tall, slightly tapered gable-top with ridge fin,
           dark-blue lower-third band, and light upper printed field) */
        '<g transform="translate(108 54)">' +
          /* Left body face (shaded chalk) */
          '<polygon points="2,98 24,108 24,42 4,34" fill="var(--chalk)" stroke="var(--ink-2)" stroke-opacity="0.22" stroke-width="0.9"/>' +
          '<polygon points="2,98 24,108 24,42 4,34" fill="var(--ink-2)" fill-opacity="0.08"/>' +
          /* Front-right body face (chalk with subtle sheen contrast) */
          '<polygon points="24,108 52,99 50,34 24,42" fill="var(--chalk)" stroke="var(--ink-2)" stroke-opacity="0.22" stroke-width="0.9"/>' +
          /* Lower-third dark-blue brand band */
          '<polygon points="2.6,77 24,86 24,108 2,98" fill="var(--blue)"/>' +
          '<polygon points="2.6,77 24,86 24,108 2,98" fill="var(--espresso)" fill-opacity="0.22"/>' +
          '<polygon points="24,86 51.4,77 52,99 24,108" fill="var(--blue)"/>' +
          '<polygon points="24,86 51.4,77 52,99 24,108" fill="var(--espresso)" fill-opacity="0.10"/>' +
          /* Thin blue rule + light printed field in upper two-thirds */
          '<line x1="24" y1="82.5" x2="51.2" y2="73.5" stroke="var(--blue)" stroke-width="1.2" stroke-opacity="0.72"/>' +
          '<polygon points="28,48 46.5,42.5 47.2,69 28,75" fill="var(--paper)" stroke="var(--blue-tint)" stroke-width="0.9"/>' +
          '<line x1="31.5" y1="54.5" x2="43.5" y2="50.8" stroke="var(--blue)" stroke-width="1.3" stroke-opacity="0.55" stroke-linecap="round"/>' +
          '<line x1="31.5" y1="59.5" x2="40.5" y2="56.8" stroke="var(--ink-2)" stroke-width="1" stroke-opacity="0.35" stroke-linecap="round"/>' +
          /* Pitched gable roof: triangular end with folded gusset + sloped front roof */
          '<polygon points="4,34 14,14 24,42" fill="var(--chalk)" stroke="var(--ink-2)" stroke-opacity="0.22" stroke-width="0.9"/>' +
          '<polygon points="7,35 14,20 21,40.5" fill="var(--ink-2)" fill-opacity="0.11"/>' +
          '<polygon points="14,14 40,7 50,34 24,42" fill="var(--paper)" stroke="var(--ink-2)" stroke-opacity="0.22" stroke-width="0.9"/>' +
          /* Narrow pinched fold/fin along the ridge */
          '<polygon points="13.5,7.5 39.5,0.8 40,7 14,14" fill="var(--chalk)" stroke="var(--ink-2)" stroke-opacity="0.28" stroke-width="0.9"/>' +
          '<line x1="14" y1="14" x2="40" y2="7" stroke="var(--ink-2)" stroke-opacity="0.24" stroke-width="1"/>' +
        '</g>' +
        /* Leek (diagonal center) */
        '<g transform="rotate(-19 188 148)">' +
          '<rect x="122" y="138" width="66" height="17" rx="8" fill="var(--paper)" stroke="var(--sage-tint)" stroke-width="1.5"/>' +
          '<path d="M184 138 L244 130 L248 142 L186 149 Z" fill="var(--sage)"/>' +
          '<path d="M184 145 L252 145 L247 157 L184 155 Z" fill="var(--sage)" fill-opacity="0.84"/>' +
          '<ellipse cx="122" cy="146.5" rx="4" ry="8" fill="var(--ochre-tint)"/>' +
        '</g>' +
        /* Heirloom tomato (back-right) */
        '<g transform="translate(232 134)">' +
          '<ellipse cx="0" cy="4" rx="23" ry="18" fill="var(--terra)"/>' +
          '<ellipse cx="-5" cy="0" rx="14" ry="10" fill="var(--clay)" fill-opacity="0.22"/>' +
          '<path d="M-8,-10 L0,-5 L8,-11 L3,-3 L10,1 L0,-2 L-9,2 L-3,-4 Z" fill="var(--sage)"/>' +
        '</g>' +
        /* Two new potatoes (front-left) */
        '<g>' +
          '<ellipse cx="132" cy="174" rx="24" ry="16" transform="rotate(-12 132 174)" fill="var(--ochre)"/>' +
          '<ellipse cx="126" cy="170" rx="12" ry="6" transform="rotate(-12 126 170)" fill="var(--ochre-tint)" fill-opacity="0.45"/>' +
          '<ellipse cx="166" cy="184" rx="19" ry="14" transform="rotate(14 166 184)" fill="var(--ochre-ink)" fill-opacity="0.82"/>' +
          '<ellipse cx="163" cy="181" rx="10" ry="5" transform="rotate(14 163 181)" fill="var(--ochre)" fill-opacity="0.55"/>' +
        '</g>' +
        /* Penne pasta cluster (front-right) */
        '<g fill="var(--ochre-tint)" stroke="var(--ochre)" stroke-width="1.2">' +
          '<polygon points="202,172 232,163 238,172 208,181"/>' +
          '<polygon points="214,183 245,176 250,185 219,192"/>' +
          '<polygon points="196,184 224,173 229,182 201,193"/>' +
        '</g>' +
        /* Fresh herbs (3 recognizable leaves with stems layered on top of ingredients) */
        '<g>' +
          /* Leaf 1 — center-left arching over the leek */
          '<path d="M174 166 Q178 158 183 151" fill="none" stroke="var(--sage)" stroke-width="2" stroke-linecap="round"/>' +
          '<path d="M182 152 C173 141 177 128 190 125 C197 136 194 148 182 152 Z" fill="var(--sage)" stroke="var(--espresso)" stroke-opacity="0.14" stroke-width="0.7"/>' +
          '<path d="M183 150 Q186 139 189 128" fill="none" stroke="var(--sage-tint)" stroke-width="0.9" stroke-opacity="0.65" stroke-linecap="round"/>' +
          /* Leaf 2 — center-right fanned toward pasta */
          '<path d="M191 169 Q198 164 205 160" fill="none" stroke="var(--sage)" stroke-width="1.9" stroke-linecap="round"/>' +
          '<path d="M204 160 C209 148 221 146 229 154 C223 165 212 167 204 160 Z" fill="var(--sage)" stroke="var(--espresso)" stroke-opacity="0.14" stroke-width="0.7"/>' +
          '<path d="M206 160 Q216 156 226 154" fill="none" stroke="var(--sage-tint)" stroke-width="0.9" stroke-opacity="0.65" stroke-linecap="round"/>' +
          /* Leaf 3 — front-left resting across potato & leek edge */
          '<path d="M168 172 Q161 168 155 164" fill="none" stroke="var(--sage)" stroke-width="1.8" stroke-linecap="round"/>' +
          '<path d="M156 165 C144 165 137 156 140 146 C151 147 158 154 156 165 Z" fill="var(--sage)" stroke="var(--espresso)" stroke-opacity="0.14" stroke-width="0.7"/>' +
          '<path d="M155 163 Q148 156 142 149" fill="none" stroke="var(--sage-tint)" stroke-width="0.9" stroke-opacity="0.65" stroke-linecap="round"/>' +
        '</g>' +
      '</svg>'
    );
  }

  function mergeGeometries(THREE, list) {
    var nonIndexed = [];
    var totalVerts = 0;
    for (var i = 0; i < list.length; i++) {
      var g = list[i].index ? list[i].toNonIndexed() : list[i];
      if (!g.attributes.normal) g.computeVertexNormals();
      nonIndexed.push(g);
      totalVerts += g.attributes.position.count;
    }
    var posArr = new Float32Array(totalVerts * 3);
    var nrmArr = new Float32Array(totalVerts * 3);
    var offset = 0;
    for (var j = 0; j < nonIndexed.length; j++) {
      var srcPos = nonIndexed[j].attributes.position.array;
      var srcNrm = nonIndexed[j].attributes.normal.array;
      posArr.set(srcPos, offset);
      nrmArr.set(srcNrm, offset);
      offset += srcPos.length;
      if (nonIndexed[j] !== list[j]) nonIndexed[j].dispose();
      list[j].dispose();
    }
    var merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(nrmArr, 3));
    return merged;
  }

  /* Soft radial shadow texture painted solely with the CSS --espresso token
     and canvas globalAlpha — zero rgb()/hex literals in JS. */
  function makeShadowTexture(THREE, espressoCss, maxAlpha) {
    var cv = document.createElement('canvas');
    cv.width = 128;
    cv.height = 128;
    var ctx = cv.getContext('2d');
    ctx.fillStyle = espressoCss;
    var rings = 18;
    for (var i = 0; i < rings; i++) {
      var t = i / (rings - 1);
      var radius = 14 + t * 48;
      var alpha = maxAlpha * Math.pow(1 - t, 1.85) / 5.5;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(64, 64, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    var tex = new THREE.CanvasTexture(cv);
    tex.needsUpdate = true;
    return tex;
  }

  function addContactShadow(THREE, parent, shadowGeo, shadowTex, track, x, z, sx, sz, opacity) {
    var mat = track(new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: opacity,
      depthWrite: false
    }));
    var m = new THREE.Mesh(shadowGeo, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, -0.072, z);
    m.scale.set(sx, sz, 1);
    m.renderOrder = 1;
    parent.add(m);
  }

  function deformPotato(geom, sx, sy, sz, seed) {
    var pos = geom.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);
      var bump = 1 + 0.065 * Math.sin(x * 4.4 + seed) * Math.cos(z * 3.9 - seed) + 0.04 * Math.sin(y * 5.6 + seed * 1.4);
      pos.setXYZ(i, x * sx * bump, y * sy * bump, z * sz * bump);
    }
    geom.computeVertexNormals();
    return geom;
  }

  /* Flat ribbon / wide-faced pasta piece with beveled diagonal ends so its
     planar face catches light clearly and reads as pasta, not a stick. */
  function makePastaPiece(THREE, matrix) {
    var g = new THREE.BoxGeometry(0.16, 0.042, 0.44, 2, 1, 4);
    var pos = g.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);
      /* Subtle trough curve across width + diagonal pasta cut at both ends */
      var arch = (x * x) * 1.25;
      var zCut = z + x * 0.42;
      pos.setXYZ(i, x, y + arch, zCut);
    }
    g.applyMatrix4(matrix);
    g.computeVertexNormals();
    return g;
  }

  /* Tapered rectangular prism for a slightly conical carton body or band */
  function makeTaperedBox(THREE, w0, d0, w1, d1, y0, y1) {
    var g = new THREE.BoxGeometry(1, 1, 1);
    var pos = g.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);
      var isTop = y > 0;
      pos.setXYZ(
        i,
        x * (isTop ? w1 : w0),
        isTop ? y1 : y0,
        z * (isTop ? d1 : d0)
      );
    }
    g.computeVertexNormals();
    return g;
  }

  /* Organic pointed herb leaf with subtle cup/arch and a slender stem */
  function makeHerbLeafWithStem(THREE, length, width, stemLen, matrix) {
    var shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.bezierCurveTo(width * 0.58, length * 0.18, width * 0.56, length * 0.68, 0, length);
    shape.bezierCurveTo(-width * 0.56, length * 0.68, -width * 0.58, length * 0.18, 0, 0);

    var leafGeo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.018,
      bevelEnabled: false,
      curveSegments: 8
    });
    leafGeo.rotateX(-Math.PI / 2);
    var pos = leafGeo.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);
      /* After rotateX(-PI/2), tip runs along -z (0 to -length) */
      var t = Math.min(1, Math.max(0, -z / length));
      var arch = 0.036 * Math.sin(t * Math.PI);
      var cup = Math.abs(x) * 0.18;
      pos.setXYZ(i, x, y + arch + cup, z);
    }
    leafGeo.applyMatrix4(matrix);
    leafGeo.computeVertexNormals();

    var stemGeo = new THREE.CylinderGeometry(0.012, 0.017, stemLen, 6, 2);
    stemGeo.rotateX(Math.PI / 2);
    var sPos = stemGeo.attributes.position;
    for (var j = 0; j < sPos.count; j++) {
      var sx = sPos.getX(j);
      var sy = sPos.getY(j);
      var sz = sPos.getZ(j);
      var st = (sz + stemLen * 0.5) / stemLen;
      sPos.setXYZ(j, sx, sy - 0.022 * st * st, sz + stemLen * 0.48);
    }
    stemGeo.applyMatrix4(matrix);
    stemGeo.computeVertexNormals();

    return [leafGeo, stemGeo];
  }

  function buildScene(THREE, palette) {
    var disposables = [];
    var track = function (res) { disposables.push(res); return res; };

    var colPaper = new THREE.Color(palette.paper);
    var colChalk = new THREE.Color(palette.chalk);
    var colEspresso = new THREE.Color(palette.espresso);
    var colInk2 = new THREE.Color(palette['ink-2']);
    var colTerra = new THREE.Color(palette.terra);
    var colClay = new THREE.Color(palette.clay);
    var colSage = new THREE.Color(palette.sage);
    var colOchre = new THREE.Color(palette.ochre);
    var colOchreInk = new THREE.Color(palette['ochre-ink']);
    var colBlue = new THREE.Color(palette.blue);
    var colBlueTint = new THREE.Color(palette['blue-tint']);
    var colSageTint = new THREE.Color(palette['sage-tint']);
    var colOchreTint = new THREE.Color(palette['ochre-tint']);

    var scene = new THREE.Scene();

    /* Warm stoneware lighting: soft ambient + directional key + gentle fill rim */
    var ambient = new THREE.AmbientLight(colChalk, 0.56);
    scene.add(ambient);

    var keyLight = new THREE.DirectionalLight(colPaper, 0.68);
    keyLight.position.set(3.4, 5.8, 3.8);
    scene.add(keyLight);

    var fillLight = new THREE.DirectionalLight(colChalk, 0.22);
    fillLight.position.set(-3.6, 2.4, -2.2);
    scene.add(fillLight);

    /* Soft ambient shadow beneath the plate */
    var plateShadowTex = track(makeShadowTexture(THREE, palette.espresso, 0.42));
    var plateShadowGeo = track(new THREE.CircleGeometry(2.22, 36));
    var plateShadowMat = track(new THREE.MeshBasicMaterial({
      map: plateShadowTex,
      transparent: true,
      depthWrite: false
    }));
    var plateShadowMesh = new THREE.Mesh(plateShadowGeo, plateShadowMat);
    plateShadowMesh.rotation.x = -Math.PI / 2;
    plateShadowMesh.position.set(0.08, -0.27, 0.10);
    scene.add(plateShadowMesh);

    /* Turntable group: rotates once on viewport entry, then rests */
    var turntable = new THREE.Group();
    turntable.rotation.y = REST_ANGLE;
    scene.add(turntable);

    /* 1. Stoneware plate with wide flat interior well, raised lip, and terracotta rim */
    var plateProfile = [
      new THREE.Vector2(0.0, -0.22),
      new THREE.Vector2(1.22, -0.22),
      new THREE.Vector2(1.32, -0.18),
      new THREE.Vector2(1.74, -0.05),
      new THREE.Vector2(1.98, 0.12),
      new THREE.Vector2(2.02, 0.17),
      new THREE.Vector2(1.90, 0.18),
      new THREE.Vector2(1.56, 0.02),
      new THREE.Vector2(1.36, -0.075),
      new THREE.Vector2(0.0, -0.082)
    ];
    var plateGeo = track(new THREE.LatheGeometry(plateProfile, 48));
    plateGeo.computeVertexNormals();
    var plateMat = track(new THREE.MeshStandardMaterial({
      color: colPaper,
      roughness: 0.56,
      metalness: 0.02
    }));
    turntable.add(new THREE.Mesh(plateGeo, plateMat));

    /* Subtle inner well surface tint so the recessed plate floor reads distinctly from the rim */
    var wellGeo = track(new THREE.CircleGeometry(1.38, 44));
    var wellMat = track(new THREE.MeshStandardMaterial({
      color: colChalk,
      roughness: 0.64,
      metalness: 0.01
    }));
    var wellMesh = new THREE.Mesh(wellGeo, wellMat);
    wellMesh.rotation.x = -Math.PI / 2;
    wellMesh.position.y = -0.078;
    turntable.add(wellMesh);

    /* Crisp terracotta glaze ring along the raised rim */
    var rimGeo = track(new THREE.TorusGeometry(1.86, 0.026, 8, 48));
    var rimMat = track(new THREE.MeshStandardMaterial({
      color: colTerra,
      roughness: 0.48,
      metalness: 0.02
    }));
    var rimMesh = new THREE.Mesh(rimGeo, rimMat);
    rimMesh.rotation.x = Math.PI / 2;
    rimMesh.position.y = 0.155;
    turntable.add(rimMesh);

    /* Delicate hairline along outer edge for definition against the light page ground */
    var edgeGeo = track(new THREE.TorusGeometry(2.00, 0.014, 6, 48));
    var edgeMat = track(new THREE.MeshStandardMaterial({
      color: colInk2.clone().lerp(colChalk, 0.55),
      roughness: 0.72,
      metalness: 0.01
    }));
    var edgeMesh = new THREE.Mesh(edgeGeo, edgeMat);
    edgeMesh.rotation.x = Math.PI / 2;
    edgeMesh.position.y = 0.165;
    turntable.add(edgeMesh);

    /* Soft contact shadows directly on the plate surface beneath each ingredient */
    var itemShadowTex = track(makeShadowTexture(THREE, palette.espresso, 0.48));
    var itemShadowGeo = track(new THREE.CircleGeometry(0.5, 24));
    addContactShadow(THREE, turntable, itemShadowGeo, itemShadowTex, track, -0.60, -0.32, 0.88, 0.76, 0.52); /* carton */
    addContactShadow(THREE, turntable, itemShadowGeo, itemShadowTex, track, 0.04, 0.02, 1.24, 0.44, 0.40);   /* leek */
    addContactShadow(THREE, turntable, itemShadowGeo, itemShadowTex, track, 0.68, -0.34, 0.68, 0.64, 0.46);  /* tomato 1 */
    addContactShadow(THREE, turntable, itemShadowGeo, itemShadowTex, track, 0.98, -0.02, 0.46, 0.44, 0.42);  /* tomato 2 */
    addContactShadow(THREE, turntable, itemShadowGeo, itemShadowTex, track, -0.64, 0.50, 0.76, 0.62, 0.46);  /* potato 1 */
    addContactShadow(THREE, turntable, itemShadowGeo, itemShadowTex, track, -0.18, 0.72, 0.60, 0.52, 0.44);  /* potato 2 */
    addContactShadow(THREE, turntable, itemShadowGeo, itemShadowTex, track, 0.54, 0.52, 0.94, 0.66, 0.36);   /* pasta */

    /* 2. Danish cream carton (gable-top, back-left)
       Taller-than-wide, slightly conical 1L body in chalk with a subtle matte
       sheen, pitched gable-top roof with pinched ridge fold/fin, dark-blue
       brand band around the lower third, and light upper printed field. */
    var cartonGroup = new THREE.Group();
    cartonGroup.position.set(-0.62, -0.075, -0.34);
    cartonGroup.rotation.y = 0.46;

    var cBaseW = 0.44;
    var cBaseD = 0.44;
    var cTopW = 0.37;
    var cTopD = 0.37;
    var cH = 0.78;
    var rH = 0.25;
    var fH = 0.085;
    var fT = 0.026;
    var bandH = cH / 3;

    var cartonBodyGeo = makeTaperedBox(THREE, cBaseW, cBaseD, cTopW, cTopD, 0, cH);

    /* Pitched gable roof matching the tapered shoulder */
    var gableShape = new THREE.Shape();
    gableShape.moveTo(-cTopD * 0.5, 0);
    gableShape.lineTo(cTopD * 0.5, 0);
    gableShape.lineTo(0, rH);
    gableShape.closePath();
    var roofGeo = new THREE.ExtrudeGeometry(gableShape, {
      depth: cTopW,
      bevelEnabled: false
    });
    roofGeo.rotateY(Math.PI / 2);
    roofGeo.translate(-cTopW * 0.5, cH, 0);

    /* Narrow pinched fold/fin along the ridge */
    var finGeo = new THREE.BoxGeometry(cTopW, fH, fT);
    finGeo.translate(0, cH + rH + fH * 0.42, 0);

    var cartonPaperGeo = track(mergeGeometries(THREE, [cartonBodyGeo, roofGeo, finGeo]));
    var cartonPaperMat = track(new THREE.MeshStandardMaterial({
      color: colChalk,
      roughness: 0.38,
      metalness: 0.04,
      flatShading: true
    }));
    cartonGroup.add(new THREE.Mesh(cartonPaperGeo, cartonPaperMat));

    /* Subtle ridge fold crease + folded gable-end gussets in muted shadow tone */
    var ridgeCreaseGeo = new THREE.BoxGeometry(cTopW + 0.008, 0.016, fT + 0.012);
    ridgeCreaseGeo.translate(0, cH + rH + 0.006, 0);

    var gussetShape = new THREE.Shape();
    gussetShape.moveTo(-cTopD * 0.34, 0.012);
    gussetShape.lineTo(cTopD * 0.34, 0.012);
    gussetShape.lineTo(0, rH * 0.68);
    gussetShape.closePath();
    var gussetLeft = new THREE.ExtrudeGeometry(gussetShape, { depth: 0.008, bevelEnabled: false });
    gussetLeft.rotateY(Math.PI / 2);
    gussetLeft.translate(-cTopW * 0.5 - 0.006, cH, 0);
    var gussetRight = new THREE.ExtrudeGeometry(gussetShape, { depth: 0.008, bevelEnabled: false });
    gussetRight.rotateY(Math.PI / 2);
    gussetRight.translate(cTopW * 0.5 - 0.002, cH, 0);

    var cartonDetailGeo = track(mergeGeometries(THREE, [ridgeCreaseGeo, gussetLeft, gussetRight]));
    var cartonDetailMat = track(new THREE.MeshStandardMaterial({
      color: colChalk.clone().lerp(colInk2, 0.24),
      roughness: 0.52,
      metalness: 0.02,
      flatShading: true
    }));
    cartonGroup.add(new THREE.Mesh(cartonDetailGeo, cartonDetailMat));

    /* Dark-blue brand band wrapping the lower third of the tapered body */
    var bandTopT = bandH / cH;
    var bandW1 = cBaseW + (cTopW - cBaseW) * bandTopT;
    var bandD1 = cBaseD + (cTopD - cBaseD) * bandTopT;
    var bandGeo = track(makeTaperedBox(
      THREE,
      cBaseW + 0.009, cBaseD + 0.009,
      bandW1 + 0.009, bandD1 + 0.009,
      0.002, bandH
    ));
    var bandMat = track(new THREE.MeshStandardMaterial({
      color: colBlue.clone().lerp(colEspresso, 0.18),
      roughness: 0.40,
      metalness: 0.04,
      flatShading: true
    }));
    cartonGroup.add(new THREE.Mesh(bandGeo, bandMat));

    /* Thin blue accent rule just above the band + light printed field on the upper surface */
    var ruleT0 = (bandH + 0.024) / cH;
    var ruleT1 = (bandH + 0.042) / cH;
    var ruleGeo = track(makeTaperedBox(
      THREE,
      cBaseW + (cTopW - cBaseW) * ruleT0 + 0.010,
      cBaseD + (cTopD - cBaseD) * ruleT0 + 0.010,
      cBaseW + (cTopW - cBaseW) * ruleT1 + 0.010,
      cBaseD + (cTopD - cBaseD) * ruleT1 + 0.010,
      bandH + 0.024, bandH + 0.042
    ));
    var ruleMat = track(new THREE.MeshStandardMaterial({
      color: colBlue,
      roughness: 0.44,
      metalness: 0.03,
      flatShading: true
    }));
    cartonGroup.add(new THREE.Mesh(ruleGeo, ruleMat));

    /* Recessed light printed-field panel on the front face above the band */
    var fieldMidY = bandH + (cH - bandH) * 0.54;
    var fieldMidT = fieldMidY / cH;
    var fieldZ = (cBaseD + (cTopD - cBaseD) * fieldMidT) * 0.5 + 0.005;
    var slopeTilt = Math.atan2((cBaseD - cTopD) * 0.5, cH);

    var fieldGeo = track(new THREE.BoxGeometry(0.24, 0.28, 0.006));
    var fieldMat = track(new THREE.MeshStandardMaterial({
      color: colPaper,
      roughness: 0.44,
      metalness: 0.02,
      flatShading: true
    }));
    var fieldMesh = new THREE.Mesh(fieldGeo, fieldMat);
    fieldMesh.position.set(0, fieldMidY, fieldZ);
    fieldMesh.rotation.x = -slopeTilt;
    cartonGroup.add(fieldMesh);

    /* Subtle printed-label lines inside the upper light field */
    var labelBar1 = new THREE.BoxGeometry(0.15, 0.018, 0.008);
    labelBar1.translate(0, 0.055, 0.003);
    var labelBar2 = new THREE.BoxGeometry(0.11, 0.012, 0.008);
    labelBar2.translate(-0.02, 0.020, 0.003);
    var labelBarsGeo = track(mergeGeometries(THREE, [labelBar1, labelBar2]));
    var labelBarsMat = track(new THREE.MeshStandardMaterial({
      color: colBlue.clone().lerp(colBlueTint, 0.25),
      roughness: 0.50,
      metalness: 0.02,
      flatShading: true
    }));
    var labelBarsMesh = new THREE.Mesh(labelBarsGeo, labelBarsMat);
    labelBarsMesh.position.set(0, fieldMidY, fieldZ);
    labelBarsMesh.rotation.x = -slopeTilt;
    cartonGroup.add(labelBarsMesh);

    turntable.add(cartonGroup);

    /* 3. Leek / porre (diagonal across center: crisp white stalk + splayed sage leaves) */
    var leekGroup = new THREE.Group();
    leekGroup.position.set(0.02, 0.045, 0.02);
    leekGroup.rotation.set(0.04, -0.36, -1.53);

    var shankGeo = track(new THREE.CylinderGeometry(0.112, 0.128, 0.86, 16, 3));
    var shankPos = shankGeo.attributes.position;
    for (var si = 0; si < shankPos.count; si++) {
      var sy = shankPos.getY(si);
      shankPos.setZ(si, shankPos.getZ(si) + sy * sy * 0.06);
    }
    shankGeo.computeVertexNormals();
    var shankMat = track(new THREE.MeshStandardMaterial({
      color: colPaper.clone().lerp(colSageTint, 0.28),
      roughness: 0.62,
      metalness: 0.01
    }));
    var shankMesh = new THREE.Mesh(shankGeo, shankMat);
    shankMesh.position.y = -0.30;
    leekGroup.add(shankMesh);

    /* Subtle root base disc */
    var rootGeo = track(new THREE.CylinderGeometry(0.124, 0.116, 0.036, 14));
    var rootMat = track(new THREE.MeshStandardMaterial({
      color: colOchreTint.clone().lerp(colOchre, 0.25),
      roughness: 0.82,
      metalness: 0.01
    }));
    var rootMesh = new THREE.Mesh(rootGeo, rootMat);
    rootMesh.position.set(0, -0.74, 0.01);
    leekGroup.add(rootMesh);

    /* Mid-green transition collar */
    var collarGeo = track(new THREE.CylinderGeometry(0.132, 0.112, 0.24, 14, 1));
    var collarMat = track(new THREE.MeshStandardMaterial({
      color: colSageTint.clone().lerp(colSage, 0.52),
      roughness: 0.68,
      metalness: 0.01
    }));
    var collarMesh = new THREE.Mesh(collarGeo, collarMat);
    collarMesh.position.set(0, 0.24, 0.01);
    leekGroup.add(collarMesh);

    /* Three flat, splayed sage leaf blades */
    var leafA = new THREE.BoxGeometry(0.18, 0.56, 0.026);
    leafA.rotateX(0.16);
    leafA.rotateZ(0.20);
    leafA.translate(-0.07, 0.60, 0.06);

    var leafB = new THREE.BoxGeometry(0.17, 0.52, 0.026);
    leafB.rotateX(-0.14);
    leafB.rotateZ(-0.18);
    leafB.translate(0.07, 0.58, -0.04);

    var leafC = new THREE.BoxGeometry(0.15, 0.44, 0.024);
    leafC.rotateX(0.04);
    leafC.rotateZ(0.02);
    leafC.translate(0.0, 0.54, 0.01);

    var leekGreenGeo = track(mergeGeometries(THREE, [leafA, leafB, leafC]));
    var leekGreenMat = track(new THREE.MeshStandardMaterial({
      color: colSage,
      roughness: 0.72,
      metalness: 0.01
    }));
    leekGroup.add(new THREE.Mesh(leekGreenGeo, leekGreenMat));
    turntable.add(leekGroup);

    /* 4. Two smooth organic new potatoes (front-left) */
    var pot1Geo = track(deformPotato(new THREE.SphereGeometry(0.27, 18, 14), 1.24, 0.76, 0.94, 1.1));
    var pot1Mat = track(new THREE.MeshStandardMaterial({
      color: colOchre.clone().lerp(colOchreTint, 0.34),
      roughness: 0.80,
      metalness: 0.01
    }));
    var pot1 = new THREE.Mesh(pot1Geo, pot1Mat);
    pot1.position.set(-0.64, 0.11, 0.50);
    pot1.rotation.set(0.12, 0.48, -0.06);
    turntable.add(pot1);

    var pot2Geo = track(deformPotato(new THREE.SphereGeometry(0.22, 16, 12), 1.16, 0.80, 0.90, 3.4));
    var pot2Mat = track(new THREE.MeshStandardMaterial({
      color: colOchre.clone().lerp(colOchreInk, 0.24),
      roughness: 0.82,
      metalness: 0.01
    }));
    var pot2 = new THREE.Mesh(pot2Geo, pot2Mat);
    pot2.position.set(-0.18, 0.09, 0.72);
    pot2.rotation.set(-0.08, -0.55, 0.10);
    turntable.add(pot2);

    /* 5. Pasta — 5 wide flat-faced pieces laid naturally across front-right */
    var pastaSpecs = [
      { pos: [0.34, -0.035, 0.48], rot: [0.06, 0.58, 0.04] },
      { pos: [0.58, -0.035, 0.36], rot: [-0.04, 1.22, 0.08] },
      { pos: [0.64, -0.035, 0.66], rot: [0.05, -0.44, -0.05] },
      { pos: [0.46, 0.018, 0.54], rot: [0.14, -0.92, 0.10] },
      { pos: [0.80, -0.032, 0.48], rot: [-0.06, 0.26, -0.06] }
    ];
    var pastaParts = [];
    for (var pi = 0; pi < pastaSpecs.length; pi++) {
      var pm = new THREE.Matrix4();
      var pq = new THREE.Quaternion().setFromEuler(new THREE.Euler(
        pastaSpecs[pi].rot[0], pastaSpecs[pi].rot[1], pastaSpecs[pi].rot[2]
      ));
      pm.compose(
        new THREE.Vector3(pastaSpecs[pi].pos[0], pastaSpecs[pi].pos[1], pastaSpecs[pi].pos[2]),
        pq,
        new THREE.Vector3(1, 1, 1)
      );
      pastaParts.push(makePastaPiece(THREE, pm));
    }
    var pastaGeo = track(mergeGeometries(THREE, pastaParts));
    var pastaMat = track(new THREE.MeshStandardMaterial({
      color: colOchreTint.clone().lerp(colOchre, 0.44),
      roughness: 0.62,
      metalness: 0.01
    }));
    turntable.add(new THREE.Mesh(pastaGeo, pastaMat));

    /* 6. Two smooth, plump round tomatoes (back-right) */
    var tom1Geo = track(new THREE.SphereGeometry(0.27, 22, 16));
    tom1Geo.scale(1.04, 0.86, 1.04);
    var tom1Mat = track(new THREE.MeshStandardMaterial({
      color: colTerra,
      roughness: 0.34,
      metalness: 0.03
    }));
    var tom1 = new THREE.Mesh(tom1Geo, tom1Mat);
    tom1.position.set(0.68, 0.14, -0.34);
    turntable.add(tom1);

    var tom2Geo = track(new THREE.SphereGeometry(0.19, 20, 14));
    tom2Geo.scale(1.02, 0.90, 1.02);
    var tom2Mat = track(new THREE.MeshStandardMaterial({
      color: colTerra.clone().lerp(colClay, 0.22),
      roughness: 0.36,
      metalness: 0.03
    }));
    var tom2 = new THREE.Mesh(tom2Geo, tom2Mat);
    tom2.position.set(0.98, 0.09, -0.02);
    turntable.add(tom2);

    /* 7. Tomato calyxes + fresh flat herb leaves merged into 1 sage draw call */
    var herbParts = [];
    var calyxTargets = [
      { x: 0.68, y: 0.37, z: -0.34, r: 0.046, len: 0.13 },
      { x: 0.98, y: 0.26, z: -0.02, r: 0.034, len: 0.10 }
    ];
    for (var ct = 0; ct < calyxTargets.length; ct++) {
      var target = calyxTargets[ct];
      var stem = new THREE.CylinderGeometry(0.014, 0.018, 0.075, 6);
      stem.translate(target.x, target.y + 0.03, target.z);
      herbParts.push(stem);
      for (var ci = 0; ci < 5; ci++) {
        var ca = (ci / 5) * Math.PI * 2;
        var sepal = new THREE.ConeGeometry(target.r * 0.72, target.len, 4);
        sepal.rotateZ(1.26);
        sepal.rotateY(ca);
        sepal.translate(target.x + Math.cos(ca) * target.r, target.y, target.z + Math.sin(ca) * target.r);
        herbParts.push(sepal);
      }
    }

    /* Three recognizable herb leaves with stems layered on top of the leek,
       potatoes, and pasta so their leaf silhouettes read clearly in muted sage. */
    var herbSprigs = [
      { pos: [-0.04, 0.21, 0.10], rot: [0.18, 0.42, -0.14], len: 0.44, w: 0.24, stem: 0.26 },
      { pos: [0.22, 0.18, 0.22],  rot: [0.22, -0.68, 0.16], len: 0.40, w: 0.22, stem: 0.24 },
      { pos: [-0.26, 0.23, 0.34], rot: [0.24, 1.48, -0.12], len: 0.36, w: 0.20, stem: 0.22 }
    ];
    for (var li = 0; li < herbSprigs.length; li++) {
      var hs = herbSprigs[li];
      var hm = new THREE.Matrix4();
      var hq = new THREE.Quaternion().setFromEuler(new THREE.Euler(
        hs.rot[0], hs.rot[1], hs.rot[2]
      ));
      hm.compose(
        new THREE.Vector3(hs.pos[0], hs.pos[1], hs.pos[2]),
        hq,
        new THREE.Vector3(1, 1, 1)
      );
      var builtLeaf = makeHerbLeafWithStem(THREE, hs.len, hs.w, hs.stem, hm);
      herbParts.push(builtLeaf[0], builtLeaf[1]);
    }

    var herbGeo = track(mergeGeometries(THREE, herbParts));
    var herbMat = track(new THREE.MeshStandardMaterial({
      color: colSage,
      roughness: 0.66,
      metalness: 0.01
    }));
    turntable.add(new THREE.Mesh(herbGeo, herbMat));

    return {
      scene: scene,
      turntable: turntable,
      dispose: function () {
        for (var i = 0; i < disposables.length; i++) {
          if (disposables[i] && typeof disposables[i].dispose === 'function') {
            disposables[i].dispose();
          }
        }
        disposables.length = 0;
      }
    };
  }

  function frameCamera(camera, width, height) {
    var aspect = width > 0 && height > 0 ? width / height : 4 / 3;
    camera.aspect = aspect;
    var fitScale = aspect < 1.33 ? (1.33 / Math.max(aspect, 0.65)) : 1;
    var dist = 6.25 * Math.min(1.32, Math.max(1.0, fitScale));
    camera.position.set(0, dist * 0.65, dist * 0.77);
    camera.lookAt(0, 0.04, 0.02);
    camera.updateProjectionMatrix();
  }

  function mount(container, opts) {
    if (!container) return null;
    opts = opts || {};
    var threeSrc = opts.threeSrc || 'assets/three.min.js';
    var mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    var DUR_ROTATE = readMs('--dur-4', 480);

    var state = {
      mode: 'svg',
      disposed: false,
      running: false,
      inViewport: false,
      hasRotated: false,
      frameCount: 0,
      buildMs: 0,
      triangles: 0,
      drawCalls: 0,
      pixelRatio: 1,
      rotationY: REST_ANGLE
    };

    var renderer = null;
    var camera = null;
    var built = null;
    var canvas = null;
    var rafId = 0;
    var animStart = null;
    var io = null;
    var ro = null;
    var cleanupContext = null;

    function showSvgFallback() {
      stopLoop();
      teardownWebGL();
      container.dataset.mode = 'svg';
      container.innerHTML = staticSvgMarkup();
      state.mode = 'svg';
      state.triangles = 0;
      state.drawCalls = 0;
    }

    function renderOnce() {
      if (!renderer || !built || !camera) return;
      renderer.render(built.scene, camera);
      state.triangles = renderer.info.render.triangles;
      state.drawCalls = renderer.info.render.calls;
      state.rotationY = built.turntable.rotation.y;
      state.frameCount += 1;
    }

    function stopLoop() {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      state.running = false;
    }

    /* Single entrance rotation (--dur-4, --ease-out) when the plate enters view,
       then settles permanently at REST_ANGLE with zero ongoing loop or timer. */
    function tick(now) {
      rafId = 0;
      if (state.disposed || mq.matches || state.mode !== 'webgl' || !built) {
        state.running = false;
        return;
      }
      if (animStart === null) animStart = now;
      var t = Math.min(1, Math.max(0, (now - animStart) / DUR_ROTATE));
      var e = easeOutToken(t);
      built.turntable.rotation.y = (REST_ANGLE - Math.PI * 2) + Math.PI * 2 * e;
      renderOnce();

      if (t < 1) {
        state.running = true;
        rafId = window.requestAnimationFrame(tick);
      } else {
        built.turntable.rotation.y = REST_ANGLE;
        renderOnce();
        state.hasRotated = true;
        state.running = false;
      }
    }

    function triggerOnceIfVisible() {
      if (state.disposed || state.hasRotated || rafId || state.mode !== 'webgl' || mq.matches || document.hidden) return;
      if (!state.inViewport) return;
      animStart = null;
      state.running = true;
      rafId = window.requestAnimationFrame(tick);
    }

    function resize() {
      if (!renderer || !camera || state.disposed) return;
      var rect = container.getBoundingClientRect();
      var w = Math.max(1, Math.round(rect.width));
      var h = Math.max(1, Math.round(rect.height));
      var dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      if (renderer.getPixelRatio() !== dpr) renderer.setPixelRatio(dpr);
      state.pixelRatio = renderer.getPixelRatio();
      renderer.setSize(w, h, false);
      frameCamera(camera, w, h);
      renderOnce();
    }

    function teardownWebGL() {
      if (cleanupContext) {
        cleanupContext();
        cleanupContext = null;
      }
      if (ro) {
        ro.disconnect();
        ro = null;
      }
      if (io) {
        io.disconnect();
        io = null;
      }
      if (built) {
        built.dispose();
        built = null;
      }
      if (renderer) {
        renderer.dispose();
        renderer = null;
      }
      if (canvas && canvas.parentNode) {
        canvas.parentNode.removeChild(canvas);
      }
      canvas = null;
      camera = null;
    }

    function startWebGL() {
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
          showSvgFallback();
          return;
        }
        if (!nextRenderer || !nextRenderer.getContext()) {
          if (nextRenderer) nextRenderer.dispose();
          showSvgFallback();
          return;
        }

        nextRenderer.shadowMap.enabled = false;
        nextRenderer.setClearAlpha(0);
        var dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
        nextRenderer.setPixelRatio(dpr);

        var palette = readPalette();
        var rect = container.getBoundingClientRect();
        var w = Math.max(1, Math.round(rect.width || 320));
        var h = Math.max(1, Math.round(rect.height || 240));

        var nextCamera = new THREE.PerspectiveCamera(34, w / h, 0.1, 30);
        frameCamera(nextCamera, w, h);
        nextRenderer.setSize(w, h, false);

        var nextBuilt = buildScene(THREE, palette);

        renderer = nextRenderer;
        camera = nextCamera;
        built = nextBuilt;
        canvas = nextCanvas;
        state.pixelRatio = renderer.getPixelRatio();
        state.mode = 'webgl';
        container.dataset.mode = 'webgl';

        var onContextLost = function (e) {
          e.preventDefault();
          showSvgFallback();
        };
        canvas.addEventListener('webglcontextlost', onContextLost, false);
        cleanupContext = function () {
          if (canvas) canvas.removeEventListener('webglcontextlost', onContextLost, false);
        };

        renderOnce();
        state.buildMs = Math.round((performance.now() - t0) * 100) / 100;

        container.innerHTML = '';
        container.appendChild(canvas);

        if ('IntersectionObserver' in window) {
          io = new IntersectionObserver(function (entries) {
            for (var i = 0; i < entries.length; i++) {
              if (entries[i].target === container) {
                state.inViewport = entries[i].isIntersecting;
                if (state.inViewport) triggerOnceIfVisible();
              }
            }
          }, { threshold: 0.15 });
          io.observe(container);
        } else {
          state.inViewport = true;
          triggerOnceIfVisible();
        }

        if ('ResizeObserver' in window) {
          ro = new ResizeObserver(function () { resize(); });
          ro.observe(container);
        } else {
          window.addEventListener('resize', resize);
        }
      }).catch(function () {
        if (!state.disposed) showSvgFallback();
      });
    }

    function onVisibilityChange() {
      if (!document.hidden && state.inViewport) triggerOnceIfVisible();
    }

    function onReducedMotionChange() {
      if (state.disposed) return;
      if (mq.matches) {
        showSvgFallback();
      } else {
        state.hasRotated = false;
        startWebGL();
      }
    }

    document.addEventListener('visibilitychange', onVisibilityChange);
    if (mq.addEventListener) mq.addEventListener('change', onReducedMotionChange);
    else if (mq.addListener) mq.addListener(onReducedMotionChange);

    /* Render lightweight SVG immediately so reserved space is filled with zero shift */
    showSvgFallback();
    if (!mq.matches) {
      startWebGL();
    }

    var handle = {
      stats: function () {
        return {
          mode: state.mode,
          running: state.running,
          inViewport: state.inViewport,
          hasRotated: state.hasRotated,
          hidden: document.hidden,
          frameCount: state.frameCount,
          buildMs: state.buildMs,
          triangles: state.triangles,
          drawCalls: state.drawCalls,
          pixelRatio: state.pixelRatio,
          rotationY: built ? built.turntable.rotation.y : state.rotationY
        };
      },
      destroy: function () {
        if (state.disposed) return;
        state.disposed = true;
        stopLoop();
        teardownWebGL();
        window.removeEventListener('resize', resize);
        document.removeEventListener('visibilitychange', onVisibilityChange);
        if (mq.removeEventListener) mq.removeEventListener('change', onReducedMotionChange);
        else if (mq.removeListener) mq.removeListener(onReducedMotionChange);
        if (window.GaffelPlate && window.GaffelPlate.current === handle) {
          window.GaffelPlate.current = null;
        }
      }
    };

    window.GaffelPlate.current = handle;
    return handle;
  }

  window.GaffelPlate = {
    mount: mount,
    staticSvgMarkup: staticSvgMarkup,
    current: null
  };
})();
