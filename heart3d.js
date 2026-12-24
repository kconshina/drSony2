/* heart3d.js · splash hero — real «Crystal Heart» GLB ("Crystal Heart" by
   Talaei, CC-BY-4.0) embedded as a Base64 Data URL in heart-data.js
   (window.HEART_GLB_BASE64) and parsed locally with THREE.GLTFLoader.parse —
   zero network requests, so it works from file:// as well as from any web
   server. The model is centred via Box3 and normalised to 2.4 units, then
   literally CUT into two complementary crystal pieces along a zigzag fracture
   line crackX(y) = sin(y * 9) * 0.14 + cos(y * 21) * 0.06: every triangle of
   the non-indexed geometry goes to leftGeometry when its centroid lies left
   of the line, otherwise to rightGeometry. Both pieces share the exact same
   boundary vertices, so at rest they mate without any gap, and when they fly
   apart each one carries realistic sharp crystal teeth along its broken rim.
   A volumetric golden "18" sits at (0, 0, 0) inside heartGroup: hidden while
   the heart is intact, its pink-gold glow starts leaking through the zigzag
   crack while the user holds the heart, and it grows to full size together
   with a golden flash and a 3D firework burst when the heart breaks open.
   The pointer/timing state machine lives in app.js; this module exposes
   window.Surprise3D = { setHold, crack, reset } and renders the 3D result. */
(function () {
  "use strict";
  var container = document.getElementById("hero-3d");
  if (!container) return;
  var holdEl = document.getElementById("splash-heart");
  if (!window.THREE || !window.Lib3D) {
    container.classList.add("is-fallback", "is-live");
    return;
  }
  var T = window.THREE;
  var L = window.Lib3D;

  /* ---- shared state (written from app.js, consumed by the frame loop) ---- */
  var state = {
    progress: 0,        /* 0..1 hold progress */
    holding: false,
    cracked: false,     /* crack() requested */
    resetTick: 0        /* incremented by reset() so the scene restores at once */
  };

  window.Surprise3D = {
    setHold: function (progress, holding) {
      state.progress = Math.max(0, Math.min(1, progress || 0));
      state.holding = !!holding;
    },
    crack: function () {
      if (state.cracked) return;
      state.cracked = true;
    },
    reset: function () {
      state.progress = 0;
      state.holding = false;
      state.cracked = false;
      state.resetTick++;
    }
  };

  /* Boots only while the splash slide is active; leaving the splash releases
     the WebGL context and textures, returning boots it again from the
     embedded HEART_GLB_BASE64 (the only model parsed at page open). */
  L.defineScene(container, function () {
    /* dim, moody studio lighting: default bright front key is disabled
       (lights: false) so white highlights never wash out the ruby colour */
    var stage = new L.Stage(container, { camZ: 5.2, camY: 0.04, fov: 35, exposure: 1.0, lights: false });
    if (!stage.ok) {
      container.classList.add("is-fallback", "is-live");
      return null;
    }
    stage.onDispose(function () {
      if (container.__heart && container.__heart.stage === stage) container.__heart = null;
      container.classList.remove("is-live", "is-error");
      if (holdEl) holdEl.classList.remove("is-live");
    });

    /* ---- deliberately subdued lights (front light is very gentle) ---- */
    var ambient = new T.AmbientLight(0x3d0a1a, 0.80);
    var keySide = new T.DirectionalLight(0xffd2df, 0.70);
    keySide.position.set(-2.9, 3.3, 2.4);
    var frontFill = new T.DirectionalLight(0xffe0ea, 0.14);
    frontFill.position.set(0, 0.35, 4.6);
    var rimMagenta = new T.DirectionalLight(0xff2d62, 0.90);
    rimMagenta.position.set(2.0, 1.2, -3.2);
    stage.add(ambient);
    stage.add(keySide);
    stage.add(frontFill);
    stage.add(rimMagenta);

    /* ---- constants ---- */
    var HEART_FIT_SIZE = 2.4;
    var BASE_EMISSIVE = 0.25;
    var BASE_OPACITY = 1.0;
    var BASE_NUMBER_EMISSIVE = 0.55;
    var CRACK_FLY_TIME = 0.78;

    /* ---- rotating group: holds both crystal halves and the golden "18" ---- */
    var heartGroup = new T.Group();
    heartGroup.name = "heartGroup";
    stage.add(heartGroup);

    /* ---- zigzag crystal fracture line in the centred model's local units ----
       y runs from the lower tip (~ -0.5) to the top notch (~ +0.5); the two
       waves together carve 4-5 sharp interlocking crystal teeth along the
       seam. Triangles are assigned by their centroid, so each tooth is a
       crisp polygonal shard rather than a smooth wavy cut. */
    function crackX(y) {
      return Math.sin(y * 9.0) * 0.14 + Math.cos(y * 21.0) * 0.06;
    }

    /* ---- material factory: saturated glossy ruby-magenta crystal ----
       Desktop: MeshPhysicalMaterial with clearcoat for the wet crystal look.
       Phones: lighter MeshStandardMaterial (no clearcoat pass), same colour,
       emissive and roughness, with envMapIntensity raised a little so the
       facets stay glossy and saturated. */
    function makeRubyMaterial() {
      if (L.isMobile) {
        return new T.MeshStandardMaterial({
          color: new T.Color(0xd90429),
          emissive: new T.Color(0x6b0520),
          emissiveIntensity: BASE_EMISSIVE,
          roughness: 0.14,
          metalness: 0.15,
          side: T.DoubleSide,
          transparent: true,
          opacity: BASE_OPACITY,
          depthWrite: true,
          envMapIntensity: 0.46
        });
      }
      return new T.MeshPhysicalMaterial({
        color: new T.Color(0xd90429),
        emissive: new T.Color(0x6b0520),
        emissiveIntensity: BASE_EMISSIVE,
        roughness: 0.14,
        metalness: 0.15,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
        side: T.DoubleSide,
        transparent: true,
        opacity: BASE_OPACITY,
        depthWrite: true,
        envMapIntensity: 0.30
      });
    }

    /* ---- model holders (filled once the embedded GLB is parsed) ---- */
    var leftHalf = null;
    var rightHalf = null;
    var leftMat = null;
    var rightMat = null;
    var splitStats = null;
    var heartReady = false;

    /* ---- volumetric golden "18" strictly at (0, 0, 0) inside heartGroup:
       hidden and tiny while the heart is intact; its glow wakes up during
       the hold and leaks out through the opening zigzag crack ---- */
    var number18 = L.buildNumber18({ size: 2.0, z: 0 });
    var numMat = number18.userData.material;
    numMat.emissiveIntensity = BASE_NUMBER_EMISSIVE;
    number18.position.set(0, 0, 0);
    number18.visible = false;
    number18.scale.setScalar(0.01);
    heartGroup.add(number18);

    /* ---- pink-gold seam glow: a soft additive halo placed just behind the
       front crystal shell (z = 0.16). Depth testing keeps it hidden behind
       the intact ruby heart; it can only be seen through the zigzag crack
       between the teeth, so the glow literally leaks out of the fracture ---- */
    function makeSeamGlowTexture() {
      var canvas = document.createElement("canvas");
      canvas.width = 128;
      canvas.height = 128;
      var ctx = canvas.getContext("2d");
      var gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
      gradient.addColorStop(0.00, "rgba(255, 224, 138, 1)");
      gradient.addColorStop(0.24, "rgba(255, 178, 86, 0.95)");
      gradient.addColorStop(0.52, "rgba(255, 112, 154, 0.60)");
      gradient.addColorStop(0.80, "rgba(255, 77, 141, 0.20)");
      gradient.addColorStop(1.00, "rgba(255, 77, 141, 0)");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 128, 128);
      var texture = new T.CanvasTexture(canvas);
      texture.colorSpace = T.SRGBColorSpace;
      return texture;
    }
    var seamGlowMat = new T.SpriteMaterial({
      map: makeSeamGlowTexture(),
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      depthTest: true,
      blending: T.AdditiveBlending
    });
    var seamGlow = new T.Sprite(seamGlowMat);
    seamGlow.name = "seam-glow";
    seamGlow.position.set(0, 0, 0.16);
    seamGlow.scale.setScalar(0.95);
    seamGlow.visible = false;
    seamGlow.renderOrder = 3;
    heartGroup.add(seamGlow);

    /* warm lights that make the golden digits glow once they wake up;
       kept very low while the heart is intact so they never wash out ruby */
    var NUM_LIGHT_BASE = 0.35;
    var NUM_LIGHT2_BASE = 0.20;
    var numLight = new T.PointLight(0xffe0a0, NUM_LIGHT_BASE, 6, 2);
    numLight.position.set(0.2, 0.15, 1.4);
    stage.add(numLight);
    var numLight2 = new T.PointLight(0xffb347, NUM_LIGHT2_BASE, 5, 2);
    numLight2.position.set(-0.4, -0.3, 0.8);
    stage.add(numLight2);

    /* ambient orbiting sparkles around the heart */
    var ambientSparks = L.buildSparks(28, { rMin: 1.75, rMax: 2.6, size: 0.08, color: 0xffb3c8 });
    ambientSparks.points.renderOrder = 1;
    stage.add(ambientSparks.points);

    /* ---- 3D firework burst: preallocated points, zero cost until cracked ---- */
    var SPARK_COUNT = 150;
    var BURST_LIFE = 1.3;
    var burstPositions = new Float32Array(SPARK_COUNT * 3);
    var burstColors = new Float32Array(SPARK_COUNT * 3);
    var burstParticles = [];
    var palette = [
      new T.Color(0xfff3c4),
      new T.Color(0xffd166),
      new T.Color(0xffb347),
      new T.Color(0xff8fb8),
      new T.Color(0xffffff)
    ];
    for (var bi = 0; bi < SPARK_COUNT; bi++) {
      burstParticles.push({ vx: 0, vy: 0, vz: 0, life: 0, maxLife: 1 });
      var pc = palette[bi % palette.length];
      burstColors[bi * 3] = pc.r;
      burstColors[bi * 3 + 1] = pc.g;
      burstColors[bi * 3 + 2] = pc.b;
      burstPositions[bi * 3 + 1] = -999;
    }
    var burstGeo = new T.BufferGeometry();
    burstGeo.setAttribute("color", new T.BufferAttribute(burstColors, 3));
    burstGeo.setAttribute("position", new T.BufferAttribute(burstPositions, 3));
    var burstMat = new T.PointsMaterial({
      size: 0.16, map: L.sparkTexture(), vertexColors: true,
      transparent: true, opacity: 1, depthWrite: false, depthTest: false,
      blending: T.AdditiveBlending, sizeAttenuation: true
    });
    var burstPoints = new T.Points(burstGeo, burstMat);
    burstPoints.frustumCulled = false;
    burstPoints.visible = false;
    burstPoints.renderOrder = 6;
    stage.add(burstPoints);
    var burstActive = false;
    var burstTime = 0;

    function launchBurst() {
      burstActive = true;
      burstTime = 0;
      burstPoints.visible = true;
      burstMat.opacity = 1;
      burstMat.size = 0.16;
      for (var i = 0; i < SPARK_COUNT; i++) {
        var p = burstParticles[i];
        var theta = Math.random() * Math.PI * 2;
        var phi = Math.acos(2 * Math.random() - 1);
        var speed = 1.4 + Math.pow(Math.random(), 0.65) * 2.7;
        p.vx = Math.sin(phi) * Math.cos(theta) * speed;
        p.vy = Math.cos(phi) * speed * 0.95 + 0.35;
        p.vz = Math.sin(phi) * Math.sin(theta) * speed * 0.55 + 0.35;
        p.life = 0;
        p.maxLife = BURST_LIFE * (0.65 + Math.random() * 0.35);
        burstPositions[i * 3] = 0;
        burstPositions[i * 3 + 1] = 0.02;
        burstPositions[i * 3 + 2] = 0.3;
      }
      burstGeo.attributes.position.needsUpdate = true;
    }

    function clearBurst() {
      burstActive = false;
      burstPoints.visible = false;
      for (var i = 0; i < SPARK_COUNT; i++) burstPositions[i * 3 + 1] = -999;
      burstGeo.attributes.position.needsUpdate = true;
    }

    function updateBurst(dt) {
      if (!burstActive) return;
      burstTime += dt;
      var alive = 0;
      var drag = Math.pow(0.1, dt);
      for (var i = 0; i < SPARK_COUNT; i++) {
        var p = burstParticles[i];
        if (p.life >= p.maxLife) continue;
        p.life += dt;
        var idx = i * 3;
        if (p.life >= p.maxLife) {
          burstPositions[idx + 1] = -999;
          continue;
        }
        p.vx *= drag;
        p.vy = p.vy * drag - 2.4 * dt;
        p.vz *= drag;
        burstPositions[idx] += p.vx * dt;
        burstPositions[idx + 1] += p.vy * dt;
        burstPositions[idx + 2] += p.vz * dt;
        alive++;
      }
      burstGeo.attributes.position.needsUpdate = true;
      burstMat.opacity = Math.max(0, 1 - burstTime / BURST_LIFE);
      burstMat.size = 0.15 + Math.sin(burstTime * 26) * 0.03;
      if (!alive || burstTime >= BURST_LIFE) clearBurst();
    }

    /* radial golden flash sprite that pops behind the "18" on crack */
    var flashMat = new T.SpriteMaterial({
      map: L.sparkTexture(), color: 0xffe2a0, transparent: true, opacity: 0,
      depthWrite: false, depthTest: false, blending: T.AdditiveBlending
    });
    var flashSprite = new T.Sprite(flashMat);
    flashSprite.position.set(0, 0, 0.35);
    flashSprite.visible = false;
    flashSprite.renderOrder = 5;
    stage.add(flashSprite);

    function easeOutCubic(x) {
      var k = 1 - x;
      return 1 - k * k * k;
    }
    function smooth01(a, b, x) {
      var k = Math.max(0, Math.min(1, (x - a) / (b - a)));
      return k * k * (3 - 2 * k);
    }

    /* ---- split the loaded crystal heart into two complementary zigzag
       pieces. Every triangle of every mesh is converted to non-indexed
       geometry, moved into the local coordinates of the centred model and
       classified by its centroid:
           centroid.x <  crackX(centroid.y)  -> leftGeometry
           centroid.x >= crackX(centroid.y)  -> rightGeometry
       Each triangle lands on exactly one side, therefore the two jagged rims
       are complementary (no holes, no gaps at rest) and every tooth on the
       left piece has the matching notch on the right piece. Normals are
       recomputed on the non-indexed pieces, giving crisp crystal facets. */
    function splitHeartGeometry(model, fitScale) {
      model.updateMatrixWorld(true);
      var leftPositions = [];
      var rightPositions = [];
      var leftUvs = [];
      var rightUvs = [];
      var hasUv = true;
      var triangleCount = 0;
      var leftTriangles = 0;
      var rightTriangles = 0;

      model.traverse(function (obj) {
        if (!obj.isMesh || !obj.geometry) return;
        var geometry = obj.geometry;
        var nonIndexed = geometry.index ? geometry.toNonIndexed() : geometry.clone();
        /* local coordinates of the centred model, BEFORE the uniform fit
           scale — crackX(y) is defined in these raw units (y in [-0.5, 0.5]) */
        nonIndexed.applyMatrix4(obj.matrixWorld);
        var position = nonIndexed.attributes.position;
        var uv = nonIndexed.attributes.uv || null;
        if (!uv) hasUv = false;

        for (var i = 0; i < position.count; i += 3) {
          var x1 = position.getX(i),     y1 = position.getY(i),     z1 = position.getZ(i);
          var x2 = position.getX(i + 1), y2 = position.getY(i + 1), z2 = position.getZ(i + 1);
          var x3 = position.getX(i + 2), y3 = position.getY(i + 2), z3 = position.getZ(i + 2);

          var cx = (x1 + x2 + x3) / 3;
          var cy = (y1 + y2 + y3) / 3;
          var lineX = crackX(cy);

          var targetPositions;
          var targetUvs;
          if (cx < lineX) {
            targetPositions = leftPositions;
            targetUvs = leftUvs;
            leftTriangles++;
          } else {
            targetPositions = rightPositions;
            targetUvs = rightUvs;
            rightTriangles++;
          }
          targetPositions.push(x1, y1, z1, x2, y2, z2, x3, y3, z3);
          if (uv) {
            targetUvs.push(
              uv.getX(i),     uv.getY(i),
              uv.getX(i + 1), uv.getY(i + 1),
              uv.getX(i + 2), uv.getY(i + 2)
            );
          }
          triangleCount++;
        }
        nonIndexed.dispose();
      });

      function finalizeGeometry(positions, uvs) {
        var out = new T.BufferGeometry();
        out.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
        if (hasUv && uvs.length === (positions.length / 3) * 2) {
          out.setAttribute("uv", new T.Float32BufferAttribute(uvs, 2));
        }
        /* scale the piece from raw model units into the fitted 2.4-unit
           heart, then recompute normals: on a non-indexed geometry this
           yields one crisp face normal per triangle (sparkling facets) */
        out.scale(fitScale, fitScale, fitScale);
        out.computeVertexNormals();
        out.computeBoundingBox();
        out.computeBoundingSphere();
        return out;
      }

      var leftGeometry = finalizeGeometry(leftPositions, leftUvs);
      var rightGeometry = finalizeGeometry(rightPositions, rightUvs);

      /* measure the teeth in world units: leftMaxX > 0 and rightMinX < 0
         means the two jagged rims reach across x = 0 and interlock */
      var leftMinX = Infinity, leftMaxX = -Infinity;
      var lp = leftGeometry.attributes.position;
      for (var li = 0; li < lp.count; li++) {
        var lx = lp.getX(li);
        if (lx < leftMinX) leftMinX = lx;
        if (lx > leftMaxX) leftMaxX = lx;
      }
      var rightMinX = Infinity, rightMaxX = -Infinity;
      var rp = rightGeometry.attributes.position;
      for (var ri = 0; ri < rp.count; ri++) {
        var rx = rp.getX(ri);
        if (rx < rightMinX) rightMinX = rx;
        if (rx > rightMaxX) rightMaxX = rx;
      }

      return {
        leftGeometry: leftGeometry,
        rightGeometry: rightGeometry,
        stats: {
          triangles: triangleCount,
          leftTriangles: leftTriangles,
          rightTriangles: rightTriangles,
          leftVertices: lp.count,
          rightVertices: rp.count,
          leftMinX: leftMinX,
          leftMaxX: leftMaxX,
          rightMinX: rightMinX,
          rightMaxX: rightMaxX,
          interlock: leftMaxX - rightMinX
        }
      };
    }

    /* ---- load the real Crystal Heart from embedded base64 ---- */
    function failHeart(err) {
      console.error('GLTF Error:', err);
      if (stage.disposed) return;
      container.classList.add("is-fallback", "is-live");
      if (holdEl) holdEl.classList.add("is-live");
    }

    function onHeartLoaded(gltf) {
      if (stage.disposed) return;
      /* diagnostic timestamps (shown in tests / devtools): raw GLB parse time
         vs. geometry split + shader pre-compile time */
      if (container.__heart) container.__heart.parsedAt = performance.now();
      try {
        var model = gltf.scene || (gltf.scenes && gltf.scenes[0]);
        if (!model) {
          failHeart(new Error("GLB has no scene"));
          return;
        }

        /* Box3 auto-fit: centre on all axes, then scale the longest dimension
           to 2.4 units so the heart fits comfortably inside the hold ring */
        model.updateMatrixWorld(true);
        var box = new T.Box3().setFromObject(model);
        var size = box.getSize(new T.Vector3());
        var center = box.getCenter(new T.Vector3());
        model.position.sub(center);
        model.updateMatrixWorld(true);
        var maxDim = Math.max(size.x, size.y, size.z);
        var fitScale = HEART_FIT_SIZE / Math.max(maxDim, 0.0001);

        /* cut the crystal model into two complementary zigzag pieces */
        var split = splitHeartGeometry(model, fitScale);
        splitStats = split.stats;

        /* both pieces get their own instance of the glossy ruby material
           (DoubleSide: true) so the broken inner faces glint like ruby facets
           and the halves can fade independently during the split */
        var baseRuby = makeRubyMaterial();
        leftMat = baseRuby.clone();
        rightMat = baseRuby.clone();

        leftHalf = new T.Mesh(split.leftGeometry, leftMat);
        leftHalf.name = "heart-left-half";
        leftHalf.renderOrder = 2;
        leftHalf.position.set(0, 0, 0);
        leftHalf.rotation.set(0, 0, 0);
        leftHalf.visible = true;

        rightHalf = new T.Mesh(split.rightGeometry, rightMat);
        rightHalf.name = "heart-right-half";
        rightHalf.renderOrder = 2;
        rightHalf.position.set(0, 0, 0);
        rightHalf.rotation.set(0, 0, 0);
        rightHalf.visible = true;

        heartGroup.add(leftHalf, rightHalf);

        /* pre-compile every shader that is hidden at rest (the golden "18",
           seam glow, flash sprite and firework points) so neither the hold
           glow nor the first crack frame ever hitches while compiling */
        try {
          number18.visible = true;
          seamGlow.visible = true;
          flashSprite.visible = true;
          burstPoints.visible = true;
          stage.renderer.compile(stage.scene, stage.camera);
        } catch (compileErr) { /* non-fatal: shaders will compile on demand */ }
        number18.visible = false;
        number18.scale.setScalar(0.01);
        seamGlow.visible = false;
        seamGlowMat.opacity = 0;
        flashSprite.visible = false;
        burstPoints.visible = false;

        heartReady = true;
        if (container.__heart) {
          container.__heart.leftHalf = leftHalf;
          container.__heart.rightHalf = rightHalf;
          container.__heart.leftMat = leftMat;
          container.__heart.rightMat = rightMat;
          container.__heart.leftGeometry = split.leftGeometry;
          container.__heart.rightGeometry = split.rightGeometry;
          container.__heart.splitStats = split.stats;
          container.__heart.ready = true;
          container.__heart.readyAt = performance.now();
          container.__heart.fitScale = fitScale;
          container.__heart.rawSize = { x: size.x, y: size.y, z: size.z };
          container.__heart.maxDim = maxDim;
        }
        container.classList.remove("is-fallback", "is-error");
      } catch (err) {
        failHeart(err);
      }
    }

    container.__heart = {
      stage: stage,
      heartGroup: heartGroup,
      leftHalf: null,
      rightHalf: null,
      leftMat: null,
      rightMat: null,
      leftGeometry: null,
      rightGeometry: null,
      splitStats: null,
      crackX: crackX,
      number18: number18,
      seamGlow: seamGlow,
      seamGlowMat: seamGlowMat,
      ready: false,
      readyAt: 0,
      fitScale: 0,
      rawSize: null,
      maxDim: 0,
      crackT: -1,
      holdSmooth: 0
    };

    if (!T.GLTFLoader) {
      failHeart(new Error("THREE.GLTFLoader is not loaded"));
      return stage;
    }
    var heartDataUrl = window.HEART_GLB_BASE64;
    if (!heartDataUrl || typeof heartDataUrl !== "string") {
      failHeart(new Error("window.HEART_GLB_BASE64 is not loaded (heart-data.js)"));
      return stage;
    }

    /* Data URL -> ArrayBuffer (cached) -> loader.parse(): zero network requests */
    try {
      var loader = new T.GLTFLoader();
      container.__heart.parseStart = performance.now();
      var heartBuffer = L.decodeDataUrl("HEART", heartDataUrl);
      container.__heart.decodeMs = performance.now() - container.__heart.parseStart;
      loader.parse(heartBuffer, '', onHeartLoaded, failHeart);
    } catch (parseErr) {
      failHeart(parseErr);
    }

    var holdSmooth = 0;
    var crackStart = -1;
    var crackNumStart = 0.01;
    var lastResetTick = state.resetTick;

    function resetHeartVisuals() {
      crackStart = -1;
      crackNumStart = 0.01;
      clearBurst();
      flashSprite.visible = false;
      flashMat.opacity = 0;
      seamGlow.visible = false;
      seamGlowMat.opacity = 0;
      seamGlow.scale.setScalar(0.95);
      seamGlow.position.set(0, 0, 0.16);
      number18.visible = false;
      number18.scale.setScalar(0.01);
      number18.position.set(0, 0, 0);
      number18.rotation.set(0, 0, 0);
      numMat.emissiveIntensity = BASE_NUMBER_EMISSIVE;
      numLight.intensity = NUM_LIGHT_BASE;
      numLight2.intensity = NUM_LIGHT2_BASE;
      if (leftHalf && rightHalf && leftMat && rightMat) {
        leftHalf.visible = true;
        rightHalf.visible = true;
        leftHalf.position.set(0, 0, 0);
        rightHalf.position.set(0, 0, 0);
        leftHalf.rotation.set(0, 0, 0);
        rightHalf.rotation.set(0, 0, 0);
        leftMat.opacity = BASE_OPACITY;
        rightMat.opacity = BASE_OPACITY;
        leftMat.emissiveIntensity = BASE_EMISSIVE;
        rightMat.emissiveIntensity = BASE_EMISSIVE;
      }
      heartGroup.position.set(0, 0, 0);
      heartGroup.rotation.set(0, 0, 0);
      heartGroup.scale.setScalar(1);
      ambientSparks.material.opacity = 0.75;
      ambientSparks.points.rotation.set(0, 0, 0);
    }

    stage.onFrame(function (t, dt) {
      var idleSway = stage.reduced ? 0.015 : 0.095;

      /* reset requested by app.js: restore the intact ruby heart at once */
      if (state.resetTick !== lastResetTick) {
        lastResetTick = state.resetTick;
        holdSmooth = 0;
        resetHeartVisuals();
      }

      holdSmooth += (state.progress - holdSmooth) * Math.min(1, dt * 14);
      if (holdSmooth < 0.0005 && state.progress === 0) holdSmooth = 0;
      var p = Math.min(1, Math.max(0, holdSmooth));

      /* crack requested: stamp the start time of the split animation and
         remember how big the "18" already is so its growth is continuous */
      if (state.cracked && crackStart < 0) {
        crackStart = t;
        crackNumStart = Math.max(0.01, number18.scale.x);
        launchBurst();
        flashSprite.visible = true;
        number18.visible = true;
      }

      var crackT = state.cracked && crackStart >= 0 ? t - crackStart : -1;

      if (crackT < 0) {
        /* ---------------- IDLE / HOLDING ---------------- */
        /* growing vibration and a slowly opening zigzag fracture: at rest
           (p = 0) both interlocking crystal pieces sit exactly at (0, 0, 0)
           and form one monolithic heart; as the hold progresses they tremble,
           swell, glow and slide apart by a few pixels so the pink-gold light
           of the "18" starts leaking through the crack between the teeth */
        var vib = Math.pow(p, 1.75);
        var amp = 0.05;
        var freq = 28 + 36 * p;
        var jx = Math.sin(t * freq) * 0.55 + Math.sin(t * freq * 1.73 + 1.3) * 0.45;
        var jy = Math.cos(t * freq * 1.31 + 0.4) * 0.55 + Math.sin(t * freq * 2.13 + 2.1) * 0.45;
        var commonX = amp * vib * jx * 0.35;
        var commonY = amp * vib * jy * 0.45;
        var crackOpen = 0.058 * Math.pow(p, 1.55);
        var jitter = amp * vib * (0.30 + 0.35 * Math.abs(jx));
        var apart = crackOpen + jitter;
        if (leftHalf && rightHalf && leftMat && rightMat) {
          leftHalf.visible = true;
          rightHalf.visible = true;
          leftHalf.position.set(commonX - apart, commonY, 0);
          rightHalf.position.set(commonX + apart, commonY, 0);
          leftHalf.rotation.set(0, 0, -amp * vib * jy * 0.6);
          rightHalf.rotation.set(0, 0, amp * vib * jy * 0.6);
          leftMat.opacity = BASE_OPACITY;
          rightMat.opacity = BASE_OPACITY;
          /* brighter glow while holding */
          leftMat.emissiveIntensity = BASE_EMISSIVE + 0.85 * p * p;
          rightMat.emissiveIntensity = BASE_EMISSIVE + 0.85 * p * p;
        }

        /* gentle float, pointer sway and hold swell of the whole group */
        var floatAmp = stage.reduced ? 0.02 : 0.055;
        heartGroup.position.y = Math.sin(t * 0.9) * floatAmp;
        var swell = 1 + 0.065 * p * p + Math.sin(t * 1.15) * 0.008;
        heartGroup.scale.setScalar(swell);
        var calm = 1 - 0.5 * p;
        heartGroup.rotation.y = stage.smooth.x * 0.38 + Math.sin(t * 0.55) * idleSway * calm;
        heartGroup.rotation.x = -stage.smooth.y * 0.22 + Math.sin(t * 0.72) * idleSway * 0.35 * calm;
        heartGroup.rotation.z = Math.sin(t * 0.42) * idleSway * 0.18 * (1 - 0.65 * p);

        /* the golden "18" stays completely hidden while the heart is intact
           and wakes up as the hold grows: visible behind the crystal, growing
           from 0.01 to ~0.80 and burning brighter so its golden digits peek
           through the opening zigzag crack between the teeth */
        number18.position.set(0, 0, 0);
        if (p > 0.02) {
          var holdNumK = smooth01(0.03, 0.92, p);
          var holdNumScale = 0.01 + 0.79 * Math.pow(holdNumK, 1.15);
          number18.visible = true;
          number18.scale.setScalar(holdNumScale);
          number18.rotation.set(0, Math.sin(t * 6.5) * 0.06 * p, 0);
        } else {
          number18.visible = false;
          number18.scale.setScalar(0.01);
          number18.rotation.set(0, 0, 0);
        }
        var numPulse = 0.5 + 0.5 * Math.sin(t * (11 + 9 * p));
        numMat.emissiveIntensity = BASE_NUMBER_EMISSIVE + 2.3 * p * p + 0.35 * p * numPulse;
        numLight.intensity = NUM_LIGHT_BASE + 1.15 * p * p;
        numLight2.intensity = NUM_LIGHT2_BASE + 0.65 * p * p;

        /* pink-gold halo behind the seam: hidden by the intact ruby shell,
           visible only through the zigzag crack and between the teeth */
        var seamK = smooth01(0.06, 0.82, p);
        seamGlow.visible = seamK > 0.001;
        seamGlowMat.opacity = seamK * (0.82 + 0.16 * Math.sin(t * 21) * p);
        seamGlow.scale.setScalar(0.95 + 0.95 * p + 0.05 * Math.sin(t * 17) * p);
        seamGlow.position.set(0, 0, 0.16);

        flashSprite.visible = false;
        flashMat.opacity = 0;
        ambientSparks.material.opacity = 0.62 + Math.sin(t * 1.35) * 0.16 + 0.2 * p;
        ambientSparks.points.rotation.y = t * 0.07;
        ambientSparks.points.rotation.z = Math.sin(t * 0.18) * 0.06;
      } else {
        /* -------- CRACKED: jagged halves fly apart → fade → golden flash -------- */
        var kf = Math.min(1, crackT / CRACK_FLY_TIME);
        var move = easeOutCubic(kf);
        var fade = 1 - smooth01(0.14, 0.92, kf);
        if (leftHalf && rightHalf && leftMat && rightMat) {
          var halvesVisible = kf < 1;
          leftHalf.visible = halvesVisible;
          rightHalf.visible = halvesVisible;
          /* the two interlocking crystal shards fly apart: left half left +
             slightly down, right half mirrored, each rotating around its own
             centre so its sharp broken teeth stay clearly visible */
          leftHalf.position.set(-2.8 * move, -0.28 * move, 0.18 * move);
          rightHalf.position.set(2.8 * move, -0.28 * move, 0.18 * move);
          leftHalf.rotation.set(0.08 * move, -0.35 * move, 0.45 * move);
          rightHalf.rotation.set(0.08 * move, 0.35 * move, -0.45 * move);
          leftMat.opacity = BASE_OPACITY * fade;
          rightMat.opacity = BASE_OPACITY * fade;
          leftMat.emissiveIntensity = BASE_EMISSIVE + 1.35 * (1 - kf) + 0.35 * fade;
          rightMat.emissiveIntensity = BASE_EMISSIVE + 1.35 * (1 - kf) + 0.35 * fade;
        }

        /* the group settles so the golden "18" stays framed in the centre */
        var settle = Math.max(0, 1 - crackT / 0.18);
        heartGroup.position.y = Math.sin(t * 0.9) * (stage.reduced ? 0.02 : 0.03);
        heartGroup.scale.setScalar(1.065 + 0.05 * Math.exp(-crackT * 5.5) + Math.sin(crackT * 22) * 0.012 * Math.exp(-crackT * 6));
        heartGroup.rotation.y = Math.sin(t * 0.5) * idleSway * 0.35 * settle;
        heartGroup.rotation.x = Math.sin(t * 0.68) * idleSway * 0.12 * settle;
        heartGroup.rotation.z = 0;

        /* the golden "18" keeps growing smoothly from its hold-time size up
           to 1.15 while the broken halves fly apart */
        number18.visible = true;
        number18.position.set(0, 0, 0);
        var numK = Math.min(1, crackT / 0.45);
        var numScale = crackNumStart + (1.15 - crackNumStart) * easeOutCubic(numK);
        if (numK >= 1) numScale = 1.15 + Math.sin((crackT - 0.45) * 5.2) * 0.018;
        number18.scale.setScalar(numScale);
        number18.rotation.set(0, Math.sin(crackT * 4.2) * 0.14 * Math.exp(-crackT * 2.2) + Math.sin(crackT * 0.9) * 0.045, 0);

        /* the hold-time seam halo hands over to the big golden flash */
        seamGlow.visible = false;
        seamGlowMat.opacity = 0;

        var flashEnv = Math.exp(-crackT * 3.4);
        numMat.emissiveIntensity = BASE_NUMBER_EMISSIVE + 3.8 * Math.exp(-crackT * 2.6) + 0.8 * Math.exp(-crackT * 1.2);
        numLight.intensity = NUM_LIGHT_BASE + 6.5 * flashEnv;
        numLight2.intensity = NUM_LIGHT2_BASE + 4.2 * flashEnv;

        /* radial golden flash sprite */
        var fk = Math.min(1, crackT / 0.5);
        flashSprite.visible = fk < 1;
        flashMat.opacity = 0.85 * Math.pow(1 - fk, 1.6);
        flashSprite.scale.setScalar(0.7 + 3.8 * easeOutCubic(fk));
        flashSprite.position.set(0, 0, 0.35);

        ambientSparks.material.opacity = Math.max(0.15, 0.5 * (1 - kf * 0.6));
        ambientSparks.points.rotation.y = t * 0.07 + crackT * 0.5;
        ambientSparks.points.rotation.z = Math.sin(t * 0.18) * 0.06;
      }

      updateBurst(dt);
      container.__heart.crackT = crackT;
      container.__heart.holdSmooth = p;
    });

    /* first rendered frame is on screen → fade the canvas in over the loader */
    stage.onReady(function () {
      container.classList.add("is-live");
      if (holdEl) holdEl.classList.add("is-live");
    });
    return stage;
  }, { name: "heart" });
})();
