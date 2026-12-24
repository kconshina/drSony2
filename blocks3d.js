/* blocks3d.js · 3D scenes for the deck blocks.
   Geometry, materials and lights are generated procedurally; the greeting
   scene loads the real Formula 1 car embedded in f1-data.js
   (window.F1_GLB_BASE64), the clicker scene loads the real ruby heart gem
   embedded in ruby-heart-data.js (window.RUBY_HEART_GLB_BASE64) and the hugs
   scene loads the real Stitch model embedded in stitch-data.js
   (window.STITCH_GLB_BASE64) — all parsed locally via GLTFLoader.parse, no
   network. Each scene lazily creates its Stage when its block becomes visible. */
(function () {
  "use strict";
  if (!window.THREE || !window.Lib3D) return;
  var T = window.THREE;
  var L = window.Lib3D;

  window.Blocks3D = window.Blocks3D || {};

  /* Scene handles (set by L.defineScene below) — used by the idle warm-up
     scheduler at the bottom of this file. */
  var sceneF1 = null;
  var sceneRuby = null;
  var sceneEnvelopes = null;
  var sceneGame = null;
  var sceneStitch = null;
  var sceneFinal = null;

  function el(id) { return document.getElementById(id); }

  var _shadowTex = null;
  function contactShadowTexture() {
    if (_shadowTex) return _shadowTex;
    var c = document.createElement("canvas");
    c.width = c.height = 64;
    var x = c.getContext("2d");
    var g = x.createRadialGradient(32, 32, 2, 32, 32, 32);
    g.addColorStop(0, "rgba(0,0,0,.6)");
    g.addColorStop(0.55, "rgba(0,0,0,.25)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    _shadowTex = new T.CanvasTexture(c);
    return _shadowTex;
  }

  /* ================================================================
     1. GREETING — real 3D Formula 1 car ("Scuderia Ferrari HP 2026
     Concept" by Flamestroke, CC-BY-ND-4.0) embedded as a base64 Data URL
     in f1-data.js (window.F1_GLB_BASE64) and decoded into an ArrayBuffer
     parsed by THREE.GLTFLoader.parse — zero network requests, so it works
     from file:// as well as from any web server. The car replaces the old
     procedural envelope under the greeting button: it is auto-centred via
     Box3 and normalised by its longest dimension to 4 units, placed in a
     dynamic three-quarter view (yaw 0.72 rad, nose tilted slightly down),
     lit by soft studio lights + a warm pink rim, gently levitates and can
     be spun with mouse / finger (soft release inertia). The camera distance
     is re-fitted every frame from the rotated bounding box, so neither the
     nose nor the rear wing is ever cropped at any rotation angle.
     ================================================================ */
  (function greetingF1() {
    var container = el("greet-3d");
    if (!container) return;
    var screen = container.closest ? container.closest(".screen") : null;

    var FIT_LEN = 4.0;            /* car length (longest Box3 dimension) after normalisation */
    var CAM_Z = 6.6;              /* initial camera distance; re-fitted every frame */
    var FOV = 32;                 /* vertical field of view */
    var REST_YAW = 0.72;          /* three-quarter view: front wing + cockpit + rear wing */
    var REST_PITCH = -0.15;       /* the nose sits at local -Z, so -0.15 rad about X dips it down */
    var PITCH_MIN = -0.48;        /* nose-down limit while dragging */
    var PITCH_MAX = 0.20;         /* nose-up limit while dragging */
    var DRAG_YAW_SPEED = 0.0075;  /* radians per dragged pixel */
    var DRAG_PITCH_SPEED = 0.0045;
    var MAX_SPIN = 7.0;           /* rad/s cap for the release inertia */
    var FILL_X = 0.86;            /* the car never exceeds ±86 % of the canvas width … */
    var FILL_Y = 0.84;            /* … nor ±84 % of its height, at any angle */

    var TAN_HALF = Math.tan(FOV * Math.PI / 360);
    var CORNERS = [
      [-1, -1, -1], [1, -1, -1], [-1, 1, -1], [1, 1, -1],
      [-1, -1, 1], [1, -1, 1], [-1, 1, 1], [1, 1, 1]
    ];

    function bootF1Stage() {
      var stage = new L.Stage(container, { camZ: CAM_Z, camY: 0, fov: FOV, exposure: 1.12, lights: false });
      if (!stage.ok) {
        console.error("WebGL Error:", "WebGL context could not be created");
        container.classList.add("is-error");
        return null;
      }

      /* explicit camera contract: straight on from +Z, re-fitted per frame */
      stage.camera.position.set(0, 0, CAM_Z);
      stage.camera.lookAt(0, 0, 0);
      stage.camera.updateProjectionMatrix();

      /* studio light for the red livery: neutral-warm ambient + bright warm
         key from the front-right, soft pink fill from the left, magenta rim
         from behind and a gentle golden accent so carbon, tyres and chrome
         never sink into darkness against the dark site background */
      var ambient = new T.AmbientLight(0xfff1f6, 0.85);
      var key = new T.DirectionalLight(0xfff6ee, 2.6);
      key.position.set(4.2, 6.0, 7.5);
      var fill = new T.DirectionalLight(0xffd9e6, 0.95);
      fill.position.set(-5.0, 2.4, 5.0);
      var rim = new T.DirectionalLight(0xff8fb8, 1.8);
      rim.position.set(-4.5, 3.2, -5.5);
      var warm = new T.DirectionalLight(0xffc98a, 0.75);
      warm.position.set(3.5, 1.2, -4.0);
      stage.scene.add(ambient, key, fill, rim, warm);

      var sparks = L.buildSparks(22, { rMin: 2.1, rMax: 3.3, size: 0.07, color: 0xffd0e0 });
      sparks.update(0);
      stage.add(sparks.points);

      var root = new T.Group();     /* handles the gentle levitation */
      stage.add(root);
      var spin = new T.Group();     /* dragged yaw / pitch + idle sway */
      root.add(spin);

      var rig = {
        stage: stage,
        ready: false,
        readyAt: 0,
        root: root,
        spin: spin,
        group: null,
        innerModel: null,
        box: null,
        size: null,
        half: null,
        fitScale: 1,
        yaw: REST_YAW,
        targetYaw: REST_YAW,
        pitch: REST_PITCH,
        targetPitch: REST_PITCH,
        velYaw: 0,
        camDist: CAM_Z,
        camX: 0,
        restYaw: REST_YAW,
        restPitch: REST_PITCH,
        pitchMin: PITCH_MIN,
        pitchMax: PITCH_MAX,
        drag: null
      };
      container.__f1 = rig;

      var canvas = stage.canvas;
      var drag = { active: false, id: null, x: 0, y: 0, lastT: 0, lastMoveT: 0 };
      rig.drag = drag;

      function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }

      /* ---------- pointer / touch drag to spin the car ---------- */
      function onPointerDown(e) {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        drag.active = true;
        drag.id = e.pointerId;
        drag.x = e.clientX;
        drag.y = e.clientY;
        drag.lastT = performance.now();
        drag.lastMoveT = drag.lastT;
        rig.velYaw = 0;
        canvas.classList.add("is-dragging");
        try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
        if (e.cancelable) e.preventDefault();
      }
      function onPointerMove(e) {
        if (!drag.active || e.pointerId !== drag.id) return;
        var now = performance.now();
        var dt = Math.max(0.012, (now - drag.lastT) / 1000);
        var dx = e.clientX - drag.x;
        var dy = e.clientY - drag.y;
        drag.x = e.clientX;
        drag.y = e.clientY;
        drag.lastT = now;
        drag.lastMoveT = now;
        var dYaw = dx * DRAG_YAW_SPEED;
        rig.targetYaw += dYaw;
        /* dragging down dips the nose, dragging up raises it */
        rig.targetPitch = clamp(rig.targetPitch - dy * DRAG_PITCH_SPEED, PITCH_MIN, PITCH_MAX);
        /* smoothed angular velocity so the car keeps spinning softly after release */
        rig.velYaw = rig.velYaw * 0.55 + clamp(dYaw / dt, -MAX_SPIN, MAX_SPIN) * 0.45;
        if (e.cancelable) e.preventDefault();
      }
      function endPointerDrag(e) {
        if (!drag.active || (e && e.pointerId !== undefined && e.pointerId !== drag.id)) return;
        var id = drag.id;
        drag.active = false;
        drag.id = null;
        canvas.classList.remove("is-dragging");
        try {
          if (id != null && canvas.hasPointerCapture && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
        } catch (err) {}
        /* holding still before lifting the finger should not fling the car */
        if (performance.now() - drag.lastMoveT > 90) rig.velYaw = 0;
      }
      canvas.addEventListener("pointerdown", onPointerDown);
      canvas.addEventListener("pointermove", onPointerMove);
      canvas.addEventListener("pointerup", endPointerDrag);
      canvas.addEventListener("pointercancel", endPointerDrag);
      canvas.addEventListener("lostpointercapture", endPointerDrag);

      var corner = new T.Vector3();
      var CORNER_X = [0, 0, 0, 0, 0, 0, 0, 0];
      var CORNER_Y = [0, 0, 0, 0, 0, 0, 0, 0];
      var CORNER_Z = [0, 0, 0, 0, 0, 0, 0, 0];

      stage.onFrame(function (t, dt) {
        var reduced = !!L.reduced;
        var sway = reduced ? 0.015 : 0.065;
        var floatY = reduced ? 0.015 : 0.055;

        /* release inertia + a very gentle return of the pitch to its rest tilt */
        if (!drag.active) {
          if (Math.abs(rig.velYaw) > 0.02) {
            rig.targetYaw += rig.velYaw * dt;
            rig.velYaw *= Math.exp(-dt * 2.8);
          } else {
            rig.velYaw = 0;
          }
          rig.targetPitch += (REST_PITCH - rig.targetPitch) * (1 - Math.exp(-dt * 1.6));
        }
        var ease = 1 - Math.exp(-dt * (drag.active ? 16 : 8));
        rig.yaw += (rig.targetYaw - rig.yaw) * ease;
        rig.pitch += (rig.targetPitch - rig.pitch) * ease;

        /* smooth levitation: slow vertical bob, tiny body roll and a soft
           idle sway around the three-quarter rest yaw / pitch */
        root.position.y = Math.sin(t * 0.92) * floatY;
        spin.rotation.x = rig.pitch - stage.smooth.y * 0.04 + Math.sin(t * 0.62) * sway * 0.35;
        spin.rotation.y = rig.yaw + stage.smooth.x * 0.06 + Math.sin(t * 0.48) * sway;
        spin.rotation.z = Math.sin(t * 0.7) * (reduced ? 0.008 : 0.022);

        /* keep the whole car inside the canvas at ANY yaw / pitch: project the
           8 corners of the rotated bounding box and take the smallest camera
           distance that keeps them inside FILL_X / FILL_Y of the viewport */
        if (rig.ready && rig.half) {
          root.updateMatrixWorld(true);
          var aspect = stage.camera.aspect || 1;
          /* start from the current smoothed camera x, then refine three times:
             first find the closest camera distance that keeps every corner
             within FILL_X / FILL_Y, then slide the camera sideways by the
             midpoint of the projected silhouette so the car stays optically
             centred even though perspective enlarges the near wing */
          var px = rig.camX, need = 2.0;
          for (var pass = 0; pass < 3; pass++) {
            need = 2.0;
            for (var ci = 0; ci < CORNERS.length; ci++) {
              var c = CORNERS[ci];
              corner.set(c[0] * rig.half.x, c[1] * rig.half.y, c[2] * rig.half.z);
              corner.applyMatrix4(spin.matrixWorld);
              if (pass === 0) {
                CORNER_X[ci] = corner.x;
                CORNER_Y[ci] = corner.y;
                CORNER_Z[ci] = corner.z;
              }
              var dx = Math.abs(CORNER_X[ci] - px) / (TAN_HALF * aspect * FILL_X);
              var dy = Math.abs(CORNER_Y[ci]) / (TAN_HALF * FILL_Y);
              var d = CORNER_Z[ci] + Math.max(dx, dy);
              if (d > need) need = d;
            }
            var minNdc = Infinity, maxNdc = -Infinity;
            for (var cj = 0; cj < CORNERS.length; cj++) {
              var ndc = (CORNER_X[cj] - px) / ((need - CORNER_Z[cj]) * TAN_HALF * aspect);
              if (ndc < minNdc) minNdc = ndc;
              if (ndc > maxNdc) maxNdc = ndc;
            }
            px += (minNdc + maxNdc) * 0.5 * need * TAN_HALF * aspect;
          }
          var fitEase = 1 - Math.exp(-dt * 5);
          rig.camDist += (need - rig.camDist) * fitEase;
          rig.camX += (px - rig.camX) * fitEase;
          stage.camera.position.set(rig.camX, 0, rig.camDist);
          stage.camera.lookAt(rig.camX, 0, 0);
        }

        sparks.update(t);
      });

      /* ---------- load the real 3D Formula 1 car from embedded base64 ---------- */
      if (!T.GLTFLoader) {
        console.error("GLTF Error:", "THREE.GLTFLoader is not loaded");
        container.classList.add("is-error");
        return stage;
      }
      var loader = new T.GLTFLoader();
      /* decoder wiring identical to the Stitch scene: attach DRACO / Meshopt
         when those decoders exist in the page (this GLB is stored
         uncompressed, so nothing extra is fetched and file:// keeps working) */
      if (typeof T.DRACOLoader === "function" && loader.setDRACOLoader) {
        try {
          var draco = new T.DRACOLoader();
          if (draco.setDecoderPath) draco.setDecoderPath("./vendor/draco/");
          loader.setDRACOLoader(draco);
        } catch (dracoErr) { /* optional decoder */ }
      }
      if (T.MeshoptDecoder && loader.setMeshoptDecoder) {
        try { loader.setMeshoptDecoder(T.MeshoptDecoder); } catch (meshoptErr) { /* optional decoder */ }
      }

      function onModelError(err) {
        console.error("GLTF Error:", err);
        if (stage.disposed) return;
        container.classList.add("is-error");
      }

      function onModelLoaded(gltf) {
        if (stage.disposed) return;
        try {
          var model = gltf.scene || (gltf.scenes && gltf.scenes[0]);
          if (!model) {
            onModelError(new Error("GLB has no scene"));
            return;
          }

          /* Box3 auto-fit: centre the car on every axis and normalise its
             longest dimension (the car length) to FIT_LEN units. Wrapping it
             in a parent Group also neutralises arbitrary Sketchfab 0.01 / 100
             node scales, so the fitted size is always exact. */
          model.updateMatrixWorld(true);
          var box = new T.Box3().setFromObject(model);
          var size = box.getSize(new T.Vector3());
          var center = box.getCenter(new T.Vector3());
          var maxDim = Math.max(size.x, size.y, size.z);
          var scale = FIT_LEN / Math.max(maxDim, 0.0001);
          model.position.sub(center);
          var group = new T.Group();
          group.name = "f1-model";
          group.add(model);
          group.scale.setScalar(scale);
          spin.add(group);

          /* crisp livery textures + livelier reflections on the chrome parts */
          var maxAniso = stage.renderer.capabilities.getMaxAnisotropy ? stage.renderer.capabilities.getMaxAnisotropy() : 1;
          model.traverse(function (obj) {
            if (!obj.isMesh) return;
            var materials = Array.isArray(obj.material) ? obj.material : [obj.material];
            materials.forEach(function (material) {
              if (!material) return;
              if (material.map) {
                material.map.anisotropy = Math.min(8, maxAniso);
                material.map.needsUpdate = true;
              }
              if (material.isMeshStandardMaterial) {
                var matName = String(material.name || "").toLowerCase();
                material.envMapIntensity = matName.indexOf("chrome") >= 0 ? 1.3 : 0.95;
                material.needsUpdate = true;
              }
            });
          });

          rig.group = group;
          rig.innerModel = model;
          rig.box = box;
          rig.size = { x: size.x, y: size.y, z: size.z };
          rig.half = { x: size.x * scale * 0.5, y: size.y * scale * 0.5, z: size.z * scale * 0.5 };
          rig.fitScale = scale;
          rig.ready = true;
          rig.readyAt = performance.now();
          container.classList.remove("is-error");
          container.classList.add("is-live");
        } catch (err) {
          onModelError(err);
        }
      }

      /* The Base64 model bundle (f1-data.js, 11 MB) is NOT a blocking script
         anymore: it is injected on demand (slide warm-up or activation), then
         the Data URL is decoded (cached) and parsed locally — zero network
         requests for the 3D asset itself, works from file:// as before. */
      stage.onDispose(function () {
        if (container.__f1 === rig) container.__f1 = null;
        container.classList.remove("is-live", "is-error");
      });
      L.loadDataScript("F1_GLB_BASE64", "./f1-data.js", function (loadErr) {
        if (stage.disposed) return;
        if (loadErr) { onModelError(loadErr); return; }
        var dataUrl = window.F1_GLB_BASE64;
        if (!dataUrl || typeof dataUrl !== "string") {
          onModelError(new Error("window.F1_GLB_BASE64 is not loaded (f1-data.js)"));
          return;
        }
        try {
          loader.parse(L.decodeDataUrl("F1", dataUrl), "", onModelLoaded, onModelError);
        } catch (parseErr) {
          onModelError(parseErr);
        }
      });

      /* iOS / Safari safety net: on some mobile browsers the
         IntersectionObserver callback that wakes a stage is delayed or races
         with the slide transition, so the F1 render loop never starts after
         the slide gains .is-active. Watch the screen's class attribute and
         force the loop to (re)start whenever this slide becomes active —
         exactly the same forced start the Stitch slide relies on
         (stage.ensureRunning() → _resize() → visible = true → _start()). */
      var f1Screen = container && container.closest ? container.closest(".screen") : null;
      if (f1Screen && "MutationObserver" in window) {
        var f1Wake = function () {
          if (f1Screen.classList.contains("is-active") && stage && stage.ok && !stage.disposed) {
            stage.slideActive = true;
            stage.ensureRunning();
          }
        };
        var f1Obs = new MutationObserver(f1Wake);
        f1Obs.observe(f1Screen, { attributes: true, attributeFilter: ["class"] });
        stage.onDispose(function () {
          try { f1Obs.disconnect(); } catch (e) {}
        });
      }

      return stage;
    }

    /* Booted only while the greeting slide is active (or by the idle warm-up
       after the splash is ready). Leaving the slide disposes the stage and
       frees its WebGL context / textures; coming back boots it again. */
    var scene = L.defineScene(container, bootF1Stage, { name: "f1" });
    sceneF1 = scene;
  })();

  /* ================================================================
     2. CLICKER — real 3D ruby heart gem ("ruby heart gem" by Werner291,
     CC-BY-4.0) embedded as a base64 Data URL in ruby-heart-data.js
     (window.RUBY_HEART_GLB_BASE64) and decoded into an ArrayBuffer parsed
     by THREE.GLTFLoader.parse — zero network requests. The faceted ruby
     crystal replaces the old procedural heart mesh, while the two neon-pink
     TorusGeometry orbits stay exactly where they were, spinning around it.
     The gem is centred through Box3 (model.position.sub(center)) and scaled
     by its farthest vertex to a radius of 1.12 units, so it always sits
     strictly inside the orbits (inner halo edge is 1.435) and never touches
     them — even at the peak of the click pulse (1.12 * 1.12 + 0.06 bob =
     1.314 < 1.435). Clicking the crystal is verified with a Raycaster
     against the real gem meshes: the crystal flares with inner ruby light,
     swells, the rings speed up and a swarm of small hearts rises.
     ================================================================ */
  (function clickerHeart() {
    var container = el("clicker-3d");
    if (!container) return;

    var HEART_RADIUS = 1.12;        /* every gem vertex stays within this radius of the origin */
    var RUBY_TINT = 0xe11d48;       /* saturated ruby-pink tint (the GLB's baseColor swatch is a flat dark #910606) */
    var RUBY_EMISSIVE = 0x6b0520;   /* soft inner ruby glow */
    var RUBY_GLOW_IDLE = 0.25;
    var RUBY_GLOW_PEAK = 1.75;
    var PULSE_SCALE = 0.12;         /* swell at full pulse: 1.12 → 1.254 radius, still strictly inside the rings */
    var BOB = 0.06;                 /* gentle levitation amplitude */
    var RING_Z_FRICTION = 1.5;      /* how quickly the click ring-boost fades (per second) */

    sceneRuby = L.defineScene(container, function () {
      var stage = new L.Stage(container, { camZ: 8, fov: 34, exposure: 1.2 });
      if (!stage.ok) return null;

      /* two thin glowing orbits (same geometry, tilts and colours as before) */
      function orbit(radius, tiltX, tiltZ, color) {
        var g = new T.Group();
        var tube = new T.Mesh(
          new T.TorusGeometry(radius, 0.028, 8, 96),
          L.MAT.neon(color, 2.6)
        );
        var halo = new T.Mesh(
          new T.TorusGeometry(radius, 0.085, 8, 96),
          L.MAT.neonGlow(color, 0.16)
        );
        g.add(tube, halo);
        g.rotation.x = tiltX;
        g.rotation.z = tiltZ;
        stage.add(g);
        g.userData.radius = radius;
        g.userData.tube = tube;
        g.userData.halo = halo;
        g.userData.tubeBase = 2.6;
        g.userData.haloBase = 0.16;
        return g;
      }
      var orb1 = orbit(1.52, 1.05, 0.35, 0xff9fc4);
      var orb2 = orbit(1.76, 1.9, -0.6, 0xff4d8d);

      /* soft inner light inside the crystal */
      var inner = new T.PointLight(0xff4d8d, 2.4, 6, 2);
      inner.position.set(0, -0.1, 0.5);
      stage.add(inner);

      /* rig: heartRoot = levitation + pulse scale, heartSpin = idle sway / pointer tilt */
      var heartRoot = new T.Group();
      stage.add(heartRoot);
      var heartSpin = new T.Group();
      heartRoot.add(heartSpin);

      var rig = {
        stage: stage,
        ready: false,
        readyAt: 0,
        root: heartRoot,
        spin: heartSpin,
        group: null,
        innerModel: null,
        hitTargets: [],
        materials: [],
        material: null,
        box: null,
        size: null,
        center: null,
        fitScale: 1,
        maxRadiusRaw: 0,
        radius: HEART_RADIUS,
        orbs: [orb1, orb2],
        orbitRadii: [1.52, 1.76],
        tubeRadius: 0.028,
        haloRadius: 0.085,
        pulse: 0,
        ringBoost: 0,
        ringSpeed: 1,
        glow: RUBY_GLOW_IDLE,
        innerLight: inner
      };
      container.__clicker = rig;

      /* rising swarm of small hearts on click */
      var swarm = [];
      var swarmGeo = L.smallHeartGeometry();
      function burst() {
        for (var i = 0; i < 9; i++) {
          var m = new T.Mesh(swarmGeo, L.MAT.candy(Math.floor(Math.random() * 5)));
          var s = 0.34 + Math.random() * 0.3;
          m.scale.setScalar(s);
          m.position.set((Math.random() - 0.5) * 1.6, -0.6 + Math.random() * 0.4, 0.6 + Math.random() * 0.5);
          m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
          stage.add(m);
          swarm.push({
            mesh: m, life: 0, max: 1.3 + Math.random() * 0.5,
            vx: (Math.random() - 0.5) * 1.1,
            vy: 1.6 + Math.random() * 1.4,
            rx: (Math.random() - 0.5) * 7,
            ry: (Math.random() - 0.5) * 7
          });
        }
      }
      var pulse = 0;
      var ringBoost = 0;

      /* ---------- Raycaster hit test against the real ruby crystal ---------- */
      var raycaster = new T.Raycaster();
      var ndc = new T.Vector2();
      function hitTest(clientX, clientY) {
        if (!rig.ready || !rig.hitTargets.length) return false;
        var rect = stage.canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return false;
        ndc.set(
          ((clientX - rect.left) / rect.width) * 2 - 1,
          -((clientY - rect.top) / rect.height) * 2 + 1
        );
        raycaster.setFromCamera(ndc, stage.camera);
        /* make sure the matrices being tested are exactly what is on screen */
        stage.scene.updateMatrixWorld(true);
        return raycaster.intersectObjects(rig.hitTargets, true).length > 0;
      }
      rig.hitTest = hitTest;

      /* pointer cursor feedback on the <button> wrapping the stage */
      var host = container.parentNode;
      function onHostMove(e) {
        host.style.cursor = hitTest(e.clientX, e.clientY) ? "pointer" : "";
      }
      function onHostLeave() { host.style.cursor = ""; }
      if (host && host.addEventListener) {
        host.addEventListener("pointermove", onHostMove, { passive: true });
        host.addEventListener("pointerleave", onHostLeave, { passive: true });
      }
      stage.onDispose(function () {
        if (host && host.removeEventListener) {
          host.removeEventListener("pointermove", onHostMove);
          host.removeEventListener("pointerleave", onHostLeave);
          host.style.cursor = "";
        }
        if (container.__clicker === rig) container.__clicker = null;
        container.classList.remove("is-live", "is-error");
        window.Blocks3D.clickerBurst = null;
        window.Blocks3D.clickerHit = null;
      });

      window.Blocks3D = window.Blocks3D || {};
      /* called from the app.js click handler with the click event: pointer
         clicks only count when the Raycaster hits the ruby heart; keyboard
         activation (Enter / Space, detail === 0) always works */
      window.Blocks3D.clickerBurst = function (ev) {
        if (ev && typeof ev.clientX === "number" && ev.detail !== 0) {
          if (!hitTest(ev.clientX, ev.clientY)) return false;
        }
        burst();
        pulse = 1;
        ringBoost = 1;
        return true;
      };
      window.Blocks3D.clickerHit = hitTest;

      stage.onFrame(function (t, dt) {
        /* pulse decay (scale bump + glow) and temporary ring boost decay */
        if (pulse > 0) pulse = Math.max(0, pulse - dt * 2.6);
        if (ringBoost > 0) ringBoost = Math.max(0, ringBoost - dt * RING_Z_FRICTION);
        var bump = pulse * pulse;
        var p = 1 + bump * PULSE_SCALE;

        /* levitation: gentle vertical bob, no drift */
        heartRoot.scale.setScalar(p);
        heartRoot.position.y = Math.sin(t * 0.9) * BOB;

        var sway = L.reduced ? 0.02 : 0.12;
        heartSpin.rotation.y = stage.smooth.x * 0.5 + Math.sin(t * 0.55) * sway;
        heartSpin.rotation.x = -stage.smooth.y * 0.3 + Math.sin(t * 0.7) * sway * 0.4;

        /* crystal glow: soft inner ruby light at rest, bright flare on click */
        var glow = RUBY_GLOW_IDLE + bump * (RUBY_GLOW_PEAK - RUBY_GLOW_IDLE);
        for (var mi = 0; mi < rig.materials.length; mi++) rig.materials[mi].emissiveIntensity = glow;
        inner.intensity = 2.4 + bump * 7.0;
        inner.distance = 6 + bump * 3.0;

        /* orbits: same base speeds, accelerated by the click burst then easing back */
        var ringSpeed = 1 + ringBoost * 3.8 + bump * 1.2;
        orb1.rotation.z += dt * 0.55 * ringSpeed;
        orb1.rotation.y = Math.sin(t * 0.4) * 0.3;
        orb2.rotation.z -= dt * 0.4 * ringSpeed;
        orb2.rotation.y = Math.cos(t * 0.35) * 0.35;

        /* neon tubes flare along with the crystal */
        var orbs = [orb1, orb2];
        for (var oi = 0; oi < orbs.length; oi++) {
          orbs[oi].userData.tube.material.emissiveIntensity = orbs[oi].userData.tubeBase + bump * 1.6;
          orbs[oi].userData.halo.material.opacity = orbs[oi].userData.haloBase + bump * 0.1;
        }

        /* keep the verification rig in sync with the animation state */
        rig.pulse = pulse;
        rig.ringBoost = ringBoost;
        rig.ringSpeed = ringSpeed;
        rig.glow = glow;

        for (var i = swarm.length - 1; i >= 0; i--) {
          var s = swarm[i];
          s.life += dt;
          if (s.life >= s.max) { stage.scene.remove(s.mesh); swarm.splice(i, 1); continue; }
          var k = s.life / s.max;
          s.mesh.position.x += s.vx * dt;
          s.mesh.position.y += s.vy * dt;
          s.mesh.rotation.x += s.rx * dt;
          s.mesh.rotation.y += s.ry * dt;
          s.mesh.scale.setScalar(s.mesh.scale.x * (1 - dt * 0.55));
          s.mesh.visible = k < 0.9;
        }
      });

      /* ---------- load the real ruby heart gem from embedded base64 ---------- */
      if (!T.GLTFLoader) {
        console.error("GLTF Error:", "THREE.GLTFLoader is not loaded");
        container.classList.add("is-error");
        container.classList.add("is-live");
        return stage;
      }
      var loader = new T.GLTFLoader();
      /* same guarded decoder wiring as the Stitch / F1 scenes: the GLB is
         stored uncompressed, but DRACO / Meshopt are attached whenever the
         page provides them */
      if (typeof T.DRACOLoader === "function" && loader.setDRACOLoader) {
        try {
          var draco = new T.DRACOLoader();
          if (draco.setDecoderPath) draco.setDecoderPath("./vendor/draco/");
          loader.setDRACOLoader(draco);
        } catch (dracoErr) { /* optional decoder */ }
      }
      if (T.MeshoptDecoder && loader.setMeshoptDecoder) {
        try { loader.setMeshoptDecoder(T.MeshoptDecoder); } catch (meshoptErr) { /* optional decoder */ }
      }

      function onModelError(err) {
        console.error("GLTF Error:", err);
        if (stage.disposed) return;
        container.classList.add("is-error");
      }

      function onModelLoaded(gltf) {
        if (stage.disposed) return;
        try {
          var model = gltf.scene || (gltf.scenes && gltf.scenes[0]);
          if (!model) { onModelError(new Error("GLB has no scene")); return; }

          /* Box3 auto-centre: move the gem so its bounding-box centre sits on
             the orbit centre (model.position.sub(center)) */
          model.updateMatrixWorld(true);
          var box = new T.Box3().setFromObject(model);
          var size = box.getSize(new T.Vector3());
          var center = box.getCenter(new T.Vector3());
          model.position.sub(center);
          model.updateMatrixWorld(true);

          /* Scale by the farthest real vertex (not just the box corner) so
             the crystal is as large as possible while a 0.315-unit air gap
             to the inner halo edge is guaranteed at every rotation angle */
          var maxRadiusRaw = 0;
          var vtx = new T.Vector3();
          model.traverse(function (obj) {
            if (!obj.isMesh || !obj.geometry || !obj.geometry.attributes || !obj.geometry.attributes.position) return;
            var pos = obj.geometry.attributes.position;
            for (var vi = 0; vi < pos.count; vi++) {
              vtx.fromBufferAttribute(pos, vi).applyMatrix4(obj.matrixWorld);
              var r = vtx.length();
              if (r > maxRadiusRaw) maxRadiusRaw = r;
            }
          });
          var scale = HEART_RADIUS / Math.max(maxRadiusRaw, 0.000001);
          var gem = new T.Group();
          gem.name = "ruby-heart-gem";
          gem.add(model);
          gem.scale.setScalar(scale);
          heartSpin.add(gem);

          /* Materials: the GLB ships a plain metallic PBR material whose
             baseColor/metal-rough textures are flat 1-colour swatches
             (#910606 base, roughness 0.05, metalness 1) plus a flat normal
             map. Keep the normal map, and upgrade the material to a wet
             clearcoat ruby with the saturated 0xe11d48 tint and a soft
             inner glow so it never reads as dark metal on the dark site. */
          var maxAniso = stage.renderer.capabilities.getMaxAnisotropy ? stage.renderer.capabilities.getMaxAnisotropy() : 1;
          model.traverse(function (obj) {
            if (!obj.isMesh) return;
            var oldMats = Array.isArray(obj.material) ? obj.material : [obj.material];
            var newMats = oldMats.map(function (src) {
              if (!src) return src;
              var mat;
              if (L.isMobile) {
                /* phones: lightweight MeshStandardMaterial, no clearcoat /
                   ior / specular lobes — the ruby stays saturated and glossy
                   through the normal map + a slightly stronger env reflection */
                mat = new T.MeshStandardMaterial({
                  name: (src.name || "ruby") + "_ruby",
                  color: RUBY_TINT,
                  normalMap: src.normalMap || null,
                  normalScale: src.normalScale ? src.normalScale.clone() : new T.Vector2(1, 1),
                  roughness: 0.10,
                  metalness: 0.85,
                  emissive: RUBY_EMISSIVE,
                  emissiveIntensity: RUBY_GLOW_IDLE,
                  envMapIntensity: 1.55,
                  side: T.DoubleSide
                });
              } else {
                mat = new T.MeshPhysicalMaterial({
                  name: (src.name || "ruby") + "_ruby",
                  color: RUBY_TINT,
                  normalMap: src.normalMap || null,
                  normalScale: src.normalScale ? src.normalScale.clone() : new T.Vector2(1, 1),
                  roughness: 0.08,
                  metalness: 0.85,
                  clearcoat: 1.0,
                  clearcoatRoughness: 0.04,
                  emissive: RUBY_EMISSIVE,
                  emissiveIntensity: RUBY_GLOW_IDLE,
                  envMapIntensity: 1.35,
                  ior: 1.77,
                  specularIntensity: 1.0,
                  side: T.DoubleSide
                });
              }
              if (mat.normalMap) {
                mat.normalMap.anisotropy = Math.min(8, maxAniso);
                mat.normalMap.needsUpdate = true;
              }
              mat.needsUpdate = true;
              rig.materials.push(mat);
              if (src !== mat && src.dispose) {
                try { src.dispose(); } catch (disposeErr) {}
              }
              return mat;
            });
            obj.material = newMats.length === 1 ? newMats[0] : newMats;
            obj.userData.rubyGem = true;
            rig.hitTargets.push(obj);
          });
          rig.material = rig.materials[0] || null;

          rig.group = gem;
          rig.innerModel = model;
          rig.box = box;
          rig.size = { x: size.x, y: size.y, z: size.z };
          rig.center = { x: center.x, y: center.y, z: center.z };
          rig.maxRadiusRaw = maxRadiusRaw;
          rig.fitScale = scale;
          rig.ready = true;
          rig.readyAt = performance.now();
          container.classList.remove("is-error");
          container.classList.add("is-live");
        } catch (err) {
          onModelError(err);
        }
      }

      container.classList.add("is-live");

      /* ruby-heart-data.js (21 KB Data URL) is injected on demand, decoded
         from a cached ArrayBuffer and parsed locally — zero network requests
         for the 3D asset itself, works from file:// as before. */
      L.loadDataScript("RUBY_HEART_GLB_BASE64", "./ruby-heart-data.js", function (loadErr) {
        if (stage.disposed) return;
        if (loadErr) { onModelError(loadErr); return; }
        var dataUrl = window.RUBY_HEART_GLB_BASE64;
        if (!dataUrl || typeof dataUrl !== "string") {
          onModelError(new Error("window.RUBY_HEART_GLB_BASE64 is not loaded (ruby-heart-data.js)"));
          return;
        }
        try {
          loader.parse(L.decodeDataUrl("RUBY", dataUrl), "", onModelLoaded, onModelError);
        } catch (parseErr) {
          onModelError(parseErr);
        }
      });
      return stage;
    }, { name: "ruby" });
  })();

  /* ================================================================
     3. ENVELOPES — five interactive 3D envelopes, raycast hover/click.
     Layout (3 top / 2 bottom) matches .env-hit hit-area buttons.
     ================================================================ */
  (function envelopes() {
    var container = el("env-stage");
    if (!container) return;
    sceneEnvelopes = L.defineScene(container, function () {
      var stage = new L.Stage(container, { camZ: 7.4, fov: 34, exposure: 1.14 });
      if (!stage.ok) return null;

      /* all five envelopes: identical scale, evenly spaced, centered with margin */
      var ENV_S = 0.5;
      var layout = [
        { x: -1.55, y: 0.80, s: ENV_S, r: -0.10 },
        { x: 0, y: 0.84, s: ENV_S, r: 0.04 },
        { x: 1.55, y: 0.80, s: ENV_S, r: 0.10 },
        { x: -1.05, y: -0.82, s: ENV_S, r: 0.07 },
        { x: 1.05, y: -0.82, s: ENV_S, r: -0.07 }
      ];
      var items = [];
      layout.forEach(function (cfg, i) {
        var env = L.buildEnvelope({ w: 2.5, h: 1.6, scale: cfg.s, seal: 1.15, y0: cfg.y, phase: i * 1.3 });
        env.group.position.set(cfg.x, cfg.y, 0);
        env.group.rotation.z = cfg.r;
        env.baseX = cfg.x;
        env.baseY = cfg.y;
        env.baseR = cfg.r;
        env.baseScale = cfg.s;
        env._fly = 0;
        env._flyCur = 0;
        /* soft contact shadow under the envelope (excluded from picking) */
        var sh = new T.Mesh(
          new T.PlaneGeometry(2.4, 2.4),
          new T.MeshBasicMaterial({ map: contactShadowTexture(), transparent: true, depthWrite: false, opacity: 0.45 })
        );
        sh.rotation.x = -Math.PI / 2;
        sh.position.set(0, -0.86, 0.15);
        sh.raycast = function () {};           /* never block picking */
        env.group.add(sh);
        /* invisible, slightly larger raycast hitbox (not a thin paper face) */
        var hit = new T.Mesh(
          new T.BoxGeometry(2.5 * cfg.s * 1.25, 1.6 * cfg.s * 1.25, 0.7),
          new T.MeshBasicMaterial({ visible: false })
        );
        hit.userData.envHitbox = true;
        hit.userData.idx = i;
        hit.raycast = T.Mesh.prototype.raycast;
        env.hitbox = hit;
        env.group.add(hit);
        stage.add(env.group);
        items.push(env);
      });

      window.Blocks3D = window.Blocks3D || {};
      /* -------- two-stage envelope mechanic -------- */
      var hintEl = container.querySelector(".env-hint");
      function showHint(on) {
        if (!hintEl) {
          hintEl = document.createElement("div");
          hintEl.className = "env-hint";
          hintEl.textContent = "Нажми ещё раз, чтобы открыть ♡";
          container.appendChild(hintEl);
        }
        hintEl.classList.toggle("show", !!on);
      }
      window.Blocks3D.envActivate = function (i) {
        var it = items[i]; if (!it) return;
        if ((it._stage || 0) === 0) {
          /* STAGE 1: fly to center, scale up, dim others */
          items.forEach(function (o, k) { o._dim = (k === i) ? 0 : 1; });
          it._stage = 1; it._fly = 1; it._zoom = 1;
          showHint(true);
        } else if (it._stage === 1) {
          /* STAGE 2: flap opens + letter rises from inside */
          it._stage = 2; it.setOpen(1); it._fly = 1;
          showHint(false);
          if (window.SurpriseApp && window.SurpriseApp.openLetter) window.SurpriseApp.openLetter(i);
        }
      };

      window.Blocks3D.envReset = function () {
        items.forEach(function (o) { o._stage = 0; o._fly = 0; o._zoom = 0; o._dim = 0; o.setOpen(0); o.setHover(false); });
        showHint(false);
        hovered = -1;
        layoutButtons();
      };

      /* reset every envelope to a clean, identical, non-hovered state */
      function resetAll() {
        hovered = -1;
        items.forEach(function (it) {
          it.setHover(false); it.setOpen(0); it._fly = 0; it._flyCur = 0;
          it.group.scale.setScalar(it.baseScale);
          it.group.position.z = 0;
        });
      }
      resetAll();

      /* raycast hover: lift + tilt the pointed envelope */
      var ray = new T.Raycaster();
      var ndc = new T.Vector2();
      var hovered = -1;
      function pick(e) {
        var canvas = stage.canvas;
        var rect = canvas.getBoundingClientRect();   /* exact canvas offset */
        if (!rect.width || !rect.height) return -1;
        ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1,
                -((e.clientY - rect.top) / rect.height) * 2 + 1);
        ray.setFromCamera(ndc, stage.camera);
        var targets = items.map(function (it) { return it.hitbox; }).filter(Boolean);
        var hits = ray.intersectObjects(targets, false);
        if (!hits.length) return -1;
        return hits[0].object.userData.idx != null ? hits[0].object.userData.idx : -1;
      }
      /* pointerdown raycast on the canvas itself */
      stage.canvas.addEventListener("pointerdown", function (e) {
        var idx = pick(e);
        if (idx >= 0 && window.Blocks3D.envActivate) { window.Blocks3D.envActivate(idx); }
      }, { passive: true });

      function onEnvPointerMove(e) {
        hovered = pick(e);
        if (stage.canvas) stage.canvas.style.cursor = hovered >= 0 ? "pointer" : "";
      }
      function onEnvPointerLeave() {
        hovered = -1;
        /* clear any stuck hover/scale on every envelope */
        items.forEach(function (it) { it.setHover(false); it._fly = 0; });
      }
      container.addEventListener("pointermove", onEnvPointerMove, { passive: true });
      container.addEventListener("pointerleave", onEnvPointerLeave, { passive: true });
      stage.onDispose(function () {
        container.removeEventListener("pointermove", onEnvPointerMove);
        container.removeEventListener("pointerleave", onEnvPointerLeave);
        if (hintEl) hintEl.classList.remove("show");
        container.classList.remove("is-live");
        window.Blocks3D.envActivate = null;
        window.Blocks3D.envReset = null;
      });

      /* keep invisible .env-hit keyboard targets aligned with the 3D envelopes */
      var btns = Array.prototype.slice.call(container.querySelectorAll(".env-hit"));
      function layoutButtons() {
        var cw = container.clientWidth, ch = container.clientHeight;
        if (!cw || !ch) return;
        var tmp = new T.Vector3();
        items.forEach(function (it, i) {
          var btn = btns[i];
          if (!btn) return;
          var c = tmp.set(it.group.position.x, it.group.position.y, it.group.position.z).project(stage.camera);
          var e = new T.Vector3(it.group.position.x + 1.25 * it.group.scale.x, it.group.position.y, it.group.position.z).project(stage.camera);
          var cx = (c.x * 0.5 + 0.5) * cw;
          var cy = (1 - (c.y * 0.5 + 0.5)) * ch;
          var hw = Math.abs(e.x - c.x) * 0.5 * cw * 1.15;
          var hh = hw * 0.62;
          btn.style.left = (cx - hw).toFixed(1) + "px";
          btn.style.top = (cy - hh).toFixed(1) + "px";
          btn.style.width = (hw * 2).toFixed(1) + "px";
          btn.style.height = (hh * 2).toFixed(1) + "px";
          btn.style.right = "auto";
          btn.style.bottom = "auto";
        });
      }
      stage.onResize(function () { layoutButtons(); });
      layoutButtons();
      /* buttons on top stay keyboard/click accessible; canvas is pointer-transparent */

      stage.onFrame(function (t) {
        for (var i = 0; i < items.length; i++) {
          var it = items[i];
          it.setHover(i === hovered);
          it.update(t, stage.smooth.x, stage.smooth.y, L.reduced ? 0.02 : 0.07);
          /* hovered envelope lifts and tilts */
          if (i === hovered) {
            it.group.position.y += 0.18;
            it.group.rotation.x += -0.14;
            it.group.rotation.z = it.baseR + (-stage.smooth.x * 0.12);
          } else {
            it.group.rotation.z = it.baseR;
          }
          /* smooth fly-forward when opening a letter */
          it._flyCur += ((it._fly || 0) - it._flyCur) * 0.14;
          it._zoomCur = (it._zoomCur || 0) + (((it._zoom || 0) - (it._zoomCur || 0)) * 0.12);
          it._dimCur = (it._dimCur || 0) + (((it._dim || 0) - (it._dimCur || 0)) * 0.12);
          var z = it._zoomCur;
          var sc = it.baseScale * (1 + 0.6 * z + 0.18 * it._flyCur - 0.15 * it._dimCur);
          it.group.scale.setScalar(sc);
          it.group.position.z = it._flyCur * 0.95 + z * 1.4;
          /* stage-1 zoom: move toward screen center, dim others slightly */
          it.group.position.x = it.baseX + (0 - it.baseX) * z;
          it.group.position.y += (0 - it.baseY) * z;
        }
      });
      container.classList.add("is-live");
      return stage;
    }, { name: "envelopes" });
  })();

  /* ================================================================
     5. HUGS + FINAL — volumetric neon-glass heart (TubeGeometry along
     a mathematical heart curve), emissive glow, floating particles.
     Text stays as HTML on top of the canvas.
     ================================================================ */
  function neonScene(container, opts) {
    if (!container) return null;
    opts = opts || {};
    return L.defineScene(container, function () {
      var stage = new L.Stage(container, { camZ: opts.camZ || 4.8, fov: 34, exposure: 1.15 });
      if (!stage.ok) return null;

      var neon = L.buildNeonHeart({
        scale: opts.scale || 0.11,
        tube: opts.tube || 0.085,
        color: 0xff9fc4,
        glowColor: 0xff4d8d,
        intensity: 3.0
      });
      stage.add(neon.group);

      var sparks = L.buildSparks(opts.sparks || 26, { rMin: 1.6, rMax: 2.5, size: 0.07, color: 0xffc0d8 });
      stage.add(sparks.points);

      stage.onFrame(function (t) {
        var sway = L.reduced ? 0.02 : 0.09;
        neon.group.rotation.y = stage.smooth.x * 0.35 + Math.sin(t * 0.5) * sway;
        neon.group.rotation.x = -stage.smooth.y * 0.2 + Math.sin(t * 0.62) * sway * 0.45;
        neon.group.position.y = Math.sin(t * 0.85) * (L.reduced ? 0.02 : 0.06);
        /* pulsing glow */
        var pulse = Math.sin(t * 1.6);
        neon.glow.material.opacity = 0.13 + pulse * 0.05;
        neon.core.material.emissiveIntensity = 3.0 + pulse * 0.55;
        sparks.update(t);
      });
      stage.onDispose(function () {
        container.classList.remove("is-live");
      });
      container.classList.add("is-live");
      return stage;
    }, { name: opts.name || "neon" });
  }

  /* ================================================================
     5. HUGS — real GLB Stitch ("Stitch Model" by Lunar Art, CC-BY-NC-4.0)
     embedded as a base64 Data URL in stitch-data.js (window.STITCH_GLB_BASE64)
     and decoded into an ArrayBuffer parsed by THREE.GLTFLoader.parse — no
     network request at all, so it works from file:// as well as from any web
     server. The model is auto-centred and scaled by its Box3 and is the only
     thing on the stage: just Stitch, gently bobbing / swaying in place.
     Drag with mouse / finger to spin it (soft inertia), gentle idle sway
     when untouched.
     ================================================================ */
  (function stitchScene() {
    var container = el("hug-3d");
    if (!container) return;
    var screen = container.closest ? container.closest(".screen") : null;

    var FIT_SIZE = 2.8;         /* longest Box3 dimension after normalisation */
    var STITCH_Y = -0.08;       /* vertical placement of the whole character */
    var CAM_Z = 5.0;            /* camera looks straight at (0, 0, 0) from z = 5 */
    var CAM_Y = 0.0;
    var FOV = 44;               /* keeps the 2.8-unit model inside NDC at all drag angles */

    var REST_PITCH = 0.02;
    var PITCH_MIN = -0.30;
    var PITCH_MAX = 0.48;
    var DRAG_YAW_SPEED = 0.0075;    /* radians per dragged pixel */
    var DRAG_PITCH_SPEED = 0.0045;
    var MAX_SPIN = 7.0;             /* rad/s cap for the release inertia */

    function bootStitchStage() {
      var stage = new L.Stage(container, { camZ: CAM_Z, camY: CAM_Y, fov: FOV, exposure: 1.0, lights: false });
      if (!stage.ok) {
        console.error('WebGL Error:', 'WebGL context could not be created');
        container.classList.add("is-error");
        return null;
      }

      /* explicit camera contract: position (0, 0, 5), looking at the origin */
      stage.camera.position.set(0, 0, CAM_Z);
      stage.camera.lookAt(0, 0, 0);
      stage.camera.updateProjectionMatrix();

      /* soft, natural studio light: a neutral ambient fill + warm key
         DirectionalLight, a cool side fill and gentle blue / pink rims */
      var ambient = new T.AmbientLight(0xfff6fb, 0.55);
      var key = new T.DirectionalLight(0xfff4ee, 2.0);
      key.position.set(3.6, 5.4, 6.5);
      var fill = new T.DirectionalLight(0xcfe0ff, 0.65);
      fill.position.set(-4.5, 2.4, 4.6);
      var rim = new T.PointLight(0x7fb6ff, 3.0, 14, 2);
      rim.position.set(-2.0, 3.0, -4.8);
      var blush = new T.PointLight(0xffc8dc, 0.9, 11, 2);
      blush.position.set(2.2, -2.0, -3.2);
      stage.scene.add(ambient, key, fill, rim, blush);

      var sparks = L.buildSparks(24, { rMin: 1.8, rMax: 2.9, size: 0.07, color: 0xbfdbfe });
      stage.add(sparks.points);

      var root = new T.Group();       /* handles the gentle vertical float */
      root.position.y = STITCH_Y;
      stage.add(root);
      var spin = new T.Group();       /* dragged rotation + idle sway */
      root.add(spin);

      var rig = {
        ready: false,
        root: root,
        spin: spin,
        group: null,
        innerModel: null,
        model: null,
        box: null,
        fitScale: 1,
        yaw: 0,
        targetYaw: 0,
        pitch: REST_PITCH,
        targetPitch: REST_PITCH,
        velYaw: 0
      };
      container.__stitch = rig;

      var canvas = stage.canvas;
      var drag = { active: false, id: null, x: 0, y: 0, lastT: 0, lastMoveT: 0 };

      function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }

      /* ---------- pointer / touch drag to rotate the model ---------- */
      function onPointerDown(e) {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        drag.active = true;
        drag.id = e.pointerId;
        drag.x = e.clientX;
        drag.y = e.clientY;
        drag.lastT = performance.now();
        drag.lastMoveT = drag.lastT;
        rig.velYaw = 0;
        canvas.classList.add("is-dragging");
        try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
        if (e.cancelable) e.preventDefault();
      }
      function onPointerMove(e) {
        if (!drag.active || e.pointerId !== drag.id) return;
        var now = performance.now();
        var dt = Math.max(0.012, (now - drag.lastT) / 1000);
        var dx = e.clientX - drag.x;
        var dy = e.clientY - drag.y;
        drag.x = e.clientX;
        drag.y = e.clientY;
        drag.lastT = now;
        drag.lastMoveT = now;
        var dYaw = dx * DRAG_YAW_SPEED;
        rig.targetYaw += dYaw;
        rig.targetPitch = clamp(rig.targetPitch + dy * DRAG_PITCH_SPEED, PITCH_MIN, PITCH_MAX);
        /* smoothed angular velocity so the model keeps spinning softly after release */
        rig.velYaw = rig.velYaw * 0.55 + clamp(dYaw / dt, -MAX_SPIN, MAX_SPIN) * 0.45;
        if (e.cancelable) e.preventDefault();
      }
      function endPointerDrag(e) {
        if (!drag.active || (e && e.pointerId !== undefined && e.pointerId !== drag.id)) return;
        var id = drag.id;
        drag.active = false;
        drag.id = null;
        canvas.classList.remove("is-dragging");
        try {
          if (id != null && canvas.hasPointerCapture && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
        } catch (err) {}
        /* holding still before lifting the finger should not fling the model */
        if (performance.now() - drag.lastMoveT > 90) rig.velYaw = 0;
      }
      canvas.addEventListener("pointerdown", onPointerDown);
      canvas.addEventListener("pointermove", onPointerMove);
      canvas.addEventListener("pointerup", endPointerDrag);
      canvas.addEventListener("pointercancel", endPointerDrag);
      canvas.addEventListener("lostpointercapture", endPointerDrag);

      stage.onFrame(function (t, dt) {
        var reduced = !!L.reduced;
        var sway = reduced ? 0.015 : 0.075;
        var floatY = reduced ? 0.015 : 0.05;

        /* inertia after release + a very gentle return to the resting pitch */
        if (!drag.active) {
          if (Math.abs(rig.velYaw) > 0.02) {
            rig.targetYaw += rig.velYaw * dt;
            rig.velYaw *= Math.exp(-dt * 3.0);
          } else {
            rig.velYaw = 0;
          }
          rig.targetPitch += (REST_PITCH - rig.targetPitch) * (1 - Math.exp(-dt * 1.5));
        }
        var ease = 1 - Math.exp(-dt * (drag.active ? 16 : 8));
        rig.yaw += (rig.targetYaw - rig.yaw) * ease;
        rig.pitch += (rig.targetPitch - rig.pitch) * ease;

        /* smooth swaying / floating of the whole character */
        root.position.y = STITCH_Y + Math.sin(t * 0.85) * floatY;
        spin.rotation.y = rig.yaw + stage.smooth.x * 0.1 + Math.sin(t * 0.5) * sway;
        spin.rotation.x = rig.pitch - stage.smooth.y * 0.06 + Math.sin(t * 0.62) * sway * 0.32;
        spin.rotation.z = Math.sin(t * 0.72) * (reduced ? 0.008 : 0.02);

        sparks.update(t);
      });

      /* release pointer listeners + per-slide state when the slide is closed */
      stage.onDispose(function () {
        canvas.removeEventListener("pointerdown", onPointerDown);
        canvas.removeEventListener("pointermove", onPointerMove);
        canvas.removeEventListener("pointerup", endPointerDrag);
        canvas.removeEventListener("pointercancel", endPointerDrag);
        canvas.removeEventListener("lostpointercapture", endPointerDrag);
        if (container.__stitch === rig) container.__stitch = null;
        container.classList.remove("is-live", "is-error");
      });

      /* ---------- load the real 3D Stitch model from embedded base64 ---------- */
      if (!T.GLTFLoader) {
        console.error('GLTF Error:', 'THREE.GLTFLoader is not loaded');
        container.classList.add("is-error");
        return stage;
      }
      var loader = new T.GLTFLoader();

      function onModelError(err) {
        console.error('GLTF Error:', err);
        if (stage.disposed) return;
        container.classList.add("is-error");
      }

      function onModelLoaded(gltf) {
        if (stage.disposed) return;
        var model = gltf.scene || (gltf.scenes && gltf.scenes[0]);
        if (!model) {
          onModelError(new Error("GLB has no scene"));
          return;
        }

        /* Box3 auto-fit: centre on all axes and wrap the model in a parent
           Group whose uniform scale normalises the largest dimension to 2.8.
           This also neutralises Sketchfab exports authored at 0.001 / 1000. */
        model.updateMatrixWorld(true);
        var box = new T.Box3().setFromObject(model);
        var size = box.getSize(new T.Vector3());
        var center = box.getCenter(new T.Vector3());
        var maxDim = Math.max(size.x, size.y, size.z);
        var scale = FIT_SIZE / Math.max(maxDim, 0.0001);
        model.position.sub(center);
        var group = new T.Group();
        group.name = "stitch-model";
        group.add(model);
        group.scale.setScalar(scale);
        spin.add(group);

        /* crisp textures + a calmer environment so colours stay natural */
        var maxAniso = stage.renderer.capabilities.getMaxAnisotropy ? stage.renderer.capabilities.getMaxAnisotropy() : 1;
        model.traverse(function (obj) {
          if (!obj.isMesh) return;
          var materials = Array.isArray(obj.material) ? obj.material : [obj.material];
          materials.forEach(function (material) {
            if (!material) return;
            if (material.map) {
              material.map.anisotropy = Math.min(4, maxAniso);
              material.map.needsUpdate = true;
            }
            if (material.normalMap) material.normalMap.anisotropy = Math.min(4, maxAniso);
            material.envMapIntensity = material.name === "Eyes" ? 0.9 : 0.78;
          });
        });

        /* Stitch only: the model itself is the whole stage */
        rig.group = group;
        rig.innerModel = model;
        rig.model = group;
        rig.box = box;
        rig.fitScale = scale;
        rig.ready = true;
        container.classList.remove("is-error");
        container.classList.add("is-live");
      }

      /* stitch-data.js (5.8 MB Data URL) is injected on demand, decoded from a
         cached ArrayBuffer and parsed locally — zero network requests for the
         3D asset itself, works from file:// as before. */
      L.loadDataScript("STITCH_GLB_BASE64", "./stitch-data.js", function (loadErr) {
        if (stage.disposed) return;
        if (loadErr) { onModelError(loadErr); return; }
        var dataUrl = window.STITCH_GLB_BASE64;
        if (!dataUrl || typeof dataUrl !== "string") {
          onModelError(new Error("window.STITCH_GLB_BASE64 is not loaded (stitch-data.js)"));
          return;
        }
        try {
          loader.parse(L.decodeDataUrl("STITCH", dataUrl), "", onModelLoaded, onModelError);
        } catch (parseErr) {
          onModelError(parseErr);
        }
      });
      return stage;
    }

    /* Booted only while the hugs slide is active (or by the idle warm-up
       after the splash is ready). Leaving the slide disposes the stage and
       frees its WebGL context / textures; coming back boots it again. */
    sceneStitch = L.defineScene(container, bootStitchStage, { name: "stitch" });
  })();

  /* reduced scale + camera pulled back so the whole heart is inside the canvas */
  sceneFinal = neonScene(el("final-3d"), { scale: 0.095, tube: 0.078, camZ: 7.4, sparks: 34, name: "final" });

  /* ================================================================
     1. COMPLIMENTS — CSS3D tilt cards + glare + 180° flip + thickness.
     ================================================================ */
  (function cards3d() {
    var cards = Array.prototype.slice.call(document.querySelectorAll(".card-flip"));
    if (!cards.length) return;

    cards.forEach(function (el) {
      /* inject glare + 3D edge layers on both faces (no markup change needed) */
      var faces = el.querySelectorAll(".card-face");
      for (var i = 0; i < faces.length; i++) {
        if (!faces[i].querySelector(".card-glare")) {
          var g = document.createElement("span");
          g.className = "card-glare"; g.setAttribute("aria-hidden", "true");
          faces[i].appendChild(g);
        }
        if (!faces[i].querySelector(".card-edge")) {
          var e = document.createElement("span");
          e.className = "card-edge"; e.setAttribute("aria-hidden", "true");
          faces[i].appendChild(e);
        }
      }

      var MAX = 14; /* tilt degrees */

      function onMove(e) {
        if (L.reduced) return;
        var r = el.getBoundingClientRect();
        if (!r.width || !r.height) return;
        var px = (e.clientX - r.left) / r.width - 0.5;
        var py = (e.clientY - r.top) / r.height - 0.5;
        var rx = -py * MAX;
        var ry = px * MAX;
        el.style.transform = "perspective(1000px) rotateX(" + rx.toFixed(2) + "deg) rotateY(" + ry.toFixed(2) + "deg) translateZ(8px)";
        var gx = ((px + 0.5) * 100).toFixed(1) + "%";
        var gy = ((py + 0.5) * 100).toFixed(1) + "%";
        var gl = el.querySelectorAll(".card-glare");
        for (var k = 0; k < gl.length; k++) {
          gl[k].style.opacity = "1";
          gl[k].style.setProperty("--gx", gx);
          gl[k].style.setProperty("--gy", gy);
        }
      }
      function onLeave() {
        el.style.transform = "";
        var gl = el.querySelectorAll(".card-glare");
        for (var k = 0; k < gl.length; k++) gl[k].style.opacity = "0";
      }
      el.addEventListener("pointermove", onMove, { passive: true });
      el.addEventListener("pointerleave", onLeave, { passive: true });
      el.addEventListener("blur", onLeave);
    });
  })();

  /* ================================================================
     4. GAME — procedural 3D "collect the hearts".
     Frustum-correct spawning + invisible sphere colliders + Raycaster.
     ================================================================ */
  (function game3d() {
    var field = el("game-field");
    if (!field) return;

    var game = {
      ready: false,
      running: false,
      paused: false,
      reduced: false,
      onScore: null,
      onWin: null,
      winShown: false,
      score: 0,
      stage: null,
      hearts: [],
      colliders: [],
      bursts: null,
      spawnT: 0,
      _spawnAcc: 0,
      heartGeo: null,

      /* compute the visible frustum size on the z=0 plane */
      viewSize: function () {
        var cam = this.stage.camera;
        var vFov = (cam.fov * Math.PI) / 180;
        var visibleHeight = 2 * Math.tan(vFov / 2) * cam.position.z;
        var visibleWidth = visibleHeight * cam.aspect;
        return { h: visibleHeight, w: visibleWidth };
      },

      start: function (onScore, reduced) {
        this.onScore = onScore || null;
        this.reduced = !!reduced || L.reduced;
        this.running = true;
        this.paused = false;
        this.score = 0;
        this.winShown = false;
        this._spawnAcc = 0;
        this.clear();
        if (this.onScore) this.onScore(0);
        /* open with a handful of hearts, then keep spawning */
        if (this.ready) {
          for (var i = 0; i < 5; i++) this.spawn();
        }
      },

      stop: function () {
        this.running = false;
        this.paused = false;
        this.clear();
      },

      setPaused: function (p) { this.paused = !!p; },

      clear: function () {
        var st = this.stage;
        for (var i = 0; i < this.hearts.length; i++) {
          if (st) st.scene.remove(this.hearts[i].mesh);
        }
        this.hearts.length = 0;
        this.colliders.length = 0;
        if (this.bursts) this.bursts.clear();
      },

      spawn: function () {
        var st = this.stage;
        if (!st || !this.heartGeo) return;
        if (this.hearts.length > 14) return;
        var v = this.viewSize();

        /* strictly inside the visible frustum at the top edge */
        var marginX = 0.8;
        var maxX = Math.max(0.1, v.w / 2 - marginX);
        var x = (Math.random() * 2 - 1) * maxX;
        var y = v.h / 2 + 0.5;
        var z = 0;

        var idx = Math.floor(Math.random() * 5);
        var mesh = new T.Mesh(this.heartGeo, L.MAT.candy(idx));
        var scale = 0.55 + Math.random() * 0.4;
        mesh.scale.setScalar(scale);
        mesh.position.set(x, y, z);
        mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
        st.scene.add(mesh);

        /* invisible, slightly larger sphere collider for forgiving raycast */
        var hit = new T.Mesh(
          new T.SphereGeometry(0.85, 12, 10),
          new T.MeshBasicMaterial({ visible: false })
        );
        hit.userData.collider = true;
        mesh.add(hit);
        this.colliders.push(hit);

        this.hearts.push({
          mesh: mesh,
          collider: hit,
          scale: scale,
          vy: -(2.2 + Math.random() * 1.8) * (this.reduced ? 0.5 : 1),
          vx: (Math.random() * 2 - 1) * 0.25,
          spinX: (Math.random() * 2 - 1) * 3,
          spinY: (Math.random() * 2 - 1) * 3,
          spinZ: (Math.random() * 2 - 1) * 3,
          phase: Math.random() * 6.28,
          baseX: x
        });
      },

      collect: function (entry) {
        var st = this.stage;
        if (!st || !entry) return;
        var i = this.hearts.indexOf(entry);
        if (i < 0) return;
        var pos = entry.mesh.position.clone();
        st.scene.remove(entry.mesh);
        var ci = this.colliders.indexOf(entry.collider);
        if (ci > -1) this.colliders.splice(ci, 1);
        this.hearts.splice(i, 1);
        if (this.bursts) this.bursts.spawn(pos, 12, { size: 0.5, speed: 3.4, life: 1.1, gravity: 1.8 });
        this.score++;
        if (this.onScore) this.onScore(this.score);
        /* win condition: 10 points */
        if (!this.winShown && this.score >= 10) {
          this.winShown = true;
          this.setPaused(true);
          if (this.onWin) this.onWin();
        }
      },

      update: function (t, dt) {
        var st = this.stage;
        if (!st) return;
        if (this.bursts) this.bursts.update(dt);
        if (!this.running || this.paused) return;

        var v = this.viewSize();
        var bottom = -v.h / 2 - 1.2;
        var maxX = Math.max(0.1, v.w / 2 - 0.6);

        /* spawn cadence */
        var interval = this.reduced ? 1.1 : 0.52;
        this.spawnT += dt;
        if (this.spawnT >= interval) { this.spawnT = 0; this.spawn(); }

        for (var i = this.hearts.length - 1; i >= 0; i--) {
          var h = this.hearts[i];
          h.mesh.position.y += h.vy * dt;
          h.mesh.position.x += (h.vx + Math.sin(t * 1.3 + h.phase) * 0.25) * dt;
          if (h.mesh.position.x > maxX) h.mesh.position.x = maxX;
          if (h.mesh.position.x < -maxX) h.mesh.position.x = -maxX;
          if (!this.reduced) {
            h.mesh.rotation.x += h.spinX * dt;
            h.mesh.rotation.y += h.spinY * dt;
            h.mesh.rotation.z += h.spinZ * dt;
          }
          if (h.mesh.position.y < bottom) {
            st.scene.remove(h.mesh);
            var ci = this.colliders.indexOf(h.collider);
            if (ci > -1) this.colliders.splice(ci, 1);
            this.hearts.splice(i, 1);
          }
        }
      }
    };

    window.Blocks3D.game = game;

    sceneGame = L.defineScene(field, function () {
      var stage = new L.Stage(field, { camZ: 12, fov: 42, exposure: 1.0 });
      if (!stage.ok) return null;
      game.stage = stage;
      game.heartGeo = L.smallHeartGeometry();
      game.bursts = new L.ParticleBurst(stage.scene, { life: 1.1, gravity: 1.8 });

      /* canvas on top, still clickable */
      stage.canvas.style.zIndex = "2";

      /* adjust spawn area when the field resizes */
      stage.onResize(function () {});

      var ray = new T.Raycaster();
      var ndc = new T.Vector2();
      function onFieldDown(e) {
        if (stage.disposed || !game.running || game.paused) return;
        var rect = stage.canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1,
                -(((e.clientY - rect.top) / rect.height) * 2 - 1));
        ray.setFromCamera(ndc, stage.camera);
        var hits = ray.intersectObjects(game.colliders, false);
        if (hits.length) {
          var node = hits[0].object;
          /* map collider back to its heart entry */
          for (var i = 0; i < game.hearts.length; i++) {
            if (game.hearts[i].collider === node) { game.collect(game.hearts[i]); break; }
          }
        }
      }
      /* forgiving cursor */
      function onFieldMove(e) {
        if (stage.disposed) return;
        if (!game.running || game.paused) { stage.canvas.style.cursor = ""; return; }
        var rect = stage.canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1,
                -(((e.clientY - rect.top) / rect.height) * 2 - 1));
        ray.setFromCamera(ndc, stage.camera);
        stage.canvas.style.cursor = ray.intersectObjects(game.colliders, false).length ? "pointer" : "";
      }
      stage.canvas.addEventListener("pointerdown", onFieldDown, { passive: true });
      stage.canvas.addEventListener("pointermove", onFieldMove, { passive: true });

      stage.onFrame(function (t, dt) { game.update(t, dt); });

      /* leaving the game slide frees its stage, hearts and bursts */
      stage.onDispose(function () {
        game.running = false;
        game.paused = false;
        game.clear();
        game.stage = null;
        game.ready = false;
        game.bursts = null;
        game.heartGeo = null;
        field.classList.remove("is-live", "paused");
      });

      game.ready = true;
      field.classList.add("is-live");

      /* a start() may have been requested before the scene was ready */
      if (game.running) {
        for (var i = 0; i < 5; i++) game.spawn();
      }
      return stage;
    }, { name: "game" });
  })();

  /* ================================================================
     IDLE PRE-WARM SCHEDULER.
     Nothing except the splash heart is parsed while the page opens.
     Once the first screen is ready (or after a slide change), the NEXT
     3D slide in deck order is prepared quietly in the background via
     requestIdleCallback / setTimeout(1.7 s) — never more than one hidden
     stage at a time. All other scenes are created only when the user
     actually navigates to their slide (Scene.activate → boot).
     ================================================================ */
  var warmOrder = [sceneF1, sceneRuby, sceneEnvelopes, sceneGame, sceneStitch, sceneFinal].filter(Boolean);
  var warmTimer = 0;

  function nextWarmScene() {
    if (!warmOrder.length) return null;
    var activeScreen = document.querySelector ? document.querySelector(".screen.is-active") : null;
    if (activeScreen) {
      var allScreens = Array.prototype.slice.call(document.querySelectorAll(".screen"));
      var activeIndex = allScreens.indexOf(activeScreen);
      for (var i = 0; i < warmOrder.length; i++) {
        var sc = warmOrder[i];
        if (!sc.screen || sc.visited || sc.active) continue;
        var idx = allScreens.indexOf(sc.screen);
        if (idx > activeIndex) return sc;
      }
      return null;
    }
    for (var j = 0; j < warmOrder.length; j++) {
      if (!warmOrder[j].visited) return warmOrder[j];
    }
    return null;
  }

  function scheduleWarm(delay) {
    if (warmTimer) return;
    if (delay == null) delay = 1700;
    var run = function () {
      warmTimer = 0;
      if (document.hidden || !L || !L.defineScene) return;
      var target = nextWarmScene();
      if (!target) return;
      if (target.isActive && target.isActive()) return;
      target.warm();
    };
    if (typeof window.requestIdleCallback === "function") {
      var ric = window.requestIdleCallback(function () { run(); }, { timeout: Math.max(delay, 1500) });
      warmTimer = { idle: ric };
    } else {
      warmTimer = window.setTimeout(run, delay);
    }
  }

  var firstWarmed = false;
  L.onSync(function () {
    /* after any navigation give the active slide a moment to settle, then
       pre-warm the next 3D slide in the background */
    if (firstWarmed) scheduleWarm(500);
  });
  L.onFirstReady(function () {
    firstWarmed = true;
    scheduleWarm(1700);
  });

  /* ================= done ================= */
})();
