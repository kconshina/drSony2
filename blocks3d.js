/* blocks3d.js · procedural 3D scenes for the deck blocks.
   Zero external assets: geometry/materials/lights are mathematical.
   Each scene lazily creates its Stage when scrolled into view. */
(function () {
  "use strict";
  if (!window.THREE || !window.Lib3D) return;
  var T = window.THREE;
  var L = window.Lib3D;

  window.Blocks3D = window.Blocks3D || {};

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
     1. GREETING — volumetric matte envelope with ruby heart seal.
     Floats, follows pointer, flap opens on hover / click.
     ================================================================ */
  (function greetingEnvelope() {
    var container = el("greet-3d");
    if (!container) return;
    L.whenVisible(container, function () {
      var stage = new L.Stage(container, { camZ: 5.2, fov: 33, exposure: 1.15 });
      if (!stage.ok) return;

      var env = L.buildEnvelope({ w: 2.5, h: 1.6, letter: true, scale: 1.05 });
      env.setOpen(0);
      stage.add(env.group);

      var sparks = L.buildSparks(16, { rMin: 1.9, rMax: 2.7, size: 0.065 });
      stage.add(sparks.points);

      var clicked = false;
      container.addEventListener("click", function () {
        clicked = !clicked;
        env.setOpen(clicked ? 1 : 0);
      });

      stage.onFrame(function (t) {
        env.setHover(stage.hover);
        env.update(t, stage.smooth.x, stage.smooth.y, L.reduced ? 0.02 : 0.09);
        sparks.update(t);
      });
      container.classList.add("is-live");
    });
  })();

  /* ================================================================
     2. CLICKER — big puffy glass heart + two glowing torus orbits.
     Click (delegated from the button) -> pulse + rising heart swarm.
     ================================================================ */
  (function clickerHeart() {
    var container = el("clicker-3d");
    if (!container) return;
    L.whenVisible(container, function () {
      var stage = new L.Stage(container, { camZ: 8, fov: 34, exposure: 1.2 });
      if (!stage.ok) return;

      /* puffy glass heart: deep bevel, transmission glass */
      var heartGeo = L.heartGeometry({
        depth: 0.7, bevelSize: 0.42, bevelThickness: 0.55,
        bevelSegments: 26, curveSegments: 64
      });
      var glassMat = new T.MeshPhysicalMaterial({
        color: 0xff8fae,
        transmission: 0.92, transparent: true, opacity: 1,
        roughness: 0.05, metalness: 0,
        ior: 1.5, thickness: 1.6,
        clearcoat: 1, clearcoatRoughness: 0.05,
        emissive: 0x4a0018, emissiveIntensity: 0.55,
        attenuationColor: new T.Color(0xff2f7d), attenuationDistance: 1.4,
        envMapIntensity: 1.4, side: T.FrontSide
      });
      var heart = new T.Mesh(heartGeo, glassMat);
      stage.add(heart);

      var core = new T.Mesh(heartGeo, L.MAT.coreGlow());
      core.scale.setScalar(0.75 * 0.84);
      stage.add(core);

      var inner = new T.PointLight(0xff4d8d, 2.4, 6, 2);
      inner.position.set(0, -0.1, 0.5);
      stage.add(inner);

      /* two thin glowing orbits */
      function orbit(radius, tiltX, tiltZ, color) {
        var g = new T.Group();
        var tube = new T.Mesh(
          new T.TorusGeometry(radius, 0.028, 10, 128),
          L.MAT.neon(color, 2.6)
        );
        var halo = new T.Mesh(
          new T.TorusGeometry(radius, 0.085, 10, 128),
          L.MAT.neonGlow(color, 0.16)
        );
        g.add(tube, halo);
        g.rotation.x = tiltX;
        g.rotation.z = tiltZ;
        stage.add(g);
        return g;
      }
      var orb1 = orbit(1.52, 1.05, 0.35, 0xff9fc4);
      var orb2 = orbit(1.76, 1.9, -0.6, 0xff4d8d);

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
      window.Blocks3D = window.Blocks3D || {};
      window.Blocks3D.clickerBurst = function () { burst(); pulse = 1; };

      stage.onFrame(function (t, dt) {
        /* pulse decay (scale bump) */
        if (pulse > 0) pulse = Math.max(0, pulse - dt * 2.6);
        var p = 1 + pulse * pulse * 0.16;

        heart.scale.setScalar(0.92 * p);
        core.scale.setScalar(0.92 * 0.82 * p);
        heart.position.y = Math.sin(t * 0.9) * 0.08;
        core.position.y = heart.position.y;

        var sway = L.reduced ? 0.02 : 0.12;
        heart.rotation.y = stage.smooth.x * 0.5 + Math.sin(t * 0.55) * sway;
        heart.rotation.x = -stage.smooth.y * 0.3 + Math.sin(t * 0.7) * sway * 0.4;
        core.rotation.copy(heart.rotation);

        orb1.rotation.z += dt * 0.55;
        orb1.rotation.y = Math.sin(t * 0.4) * 0.3;
        orb2.rotation.z -= dt * 0.4;
        orb2.rotation.y = Math.cos(t * 0.35) * 0.35;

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
      container.classList.add("is-live");
    });
  })();

  /* ================================================================
     3. ENVELOPES — five interactive 3D envelopes, raycast hover/click.
     Layout (3 top / 2 bottom) matches .env-hit hit-area buttons.
     ================================================================ */
  (function envelopes() {
    var container = el("env-stage");
    if (!container) return;
    L.whenVisible(container, function () {
      var stage = new L.Stage(container, { camZ: 7.4, fov: 34, exposure: 1.14 });
      if (!stage.ok) return;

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
      var hintEl = null;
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
          if (window.Blocks3D.envOpenLetter) window.Blocks3D.envOpenLetter(i);
          else openLetter(i);
        }
      };

      window.Blocks3D.envReset = function () {
        items.forEach(function (o) { o._stage = 0; o._fly = 0; o._zoom = 0; o._dim = 0; o.setOpen(0); o.setHover(false); });
        showHint(false);
        hovered = -1;
        layoutButtons();
      };

      window.Blocks3D.envOpen = window.Blocks3D.envActivate;

      function openLetter(idx) { if (window.SurpriseApp && window.SurpriseApp.openLetter) window.SurpriseApp.openLetter(idx); }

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

      container.addEventListener("pointermove", function (e) {
        hovered = pick(e);
        var cs = stage.canvas.style; cs.cursor = hovered >= 0 ? "pointer" : "";
      }, { passive: true });
      container.addEventListener("pointerleave", function () {
        hovered = -1;
        /* clear any stuck hover/scale on every envelope */
        items.forEach(function (it) { it.setHover(false); it._fly = 0; });
      }, { passive: true });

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
    });
  })();

  /* ================================================================
     4. GALLERY — four procedural 3D slides inside the polaroid.
     ================================================================ */
  (function gallery3d() {
    var container = el("gallery-3d");
    if (!container) return;
    L.whenVisible(container, function () {
      var stage = new L.Stage(container, { camZ: 5.6, fov: 34, exposure: 1.18 });
      if (!stage.ok) return;

      var slides = [];

      /* slide 1: clean polished crystal heart (no ribbon, no bow) */
      (function () {
        var g = new T.Group();
        var galleryGlass = new T.MeshPhysicalMaterial({
          color: 0xff5f92, roughness: 0.12, metalness: 0.0,
          clearcoat: 1.0, clearcoatRoughness: 0.05,
          emissive: 0x4a0018, emissiveIntensity: 0.32,
          envMapIntensity: 1.5, transparent: true, opacity: 0.94
        });
        var built = L.buildCrystalHeart({
          scale: 0.95, wrap: false, bow: false, core: false, material: galleryGlass
        });
        g.add(built.group);
        var sp = L.buildSparks(18, { rMin: 1.7, rMax: 2.5, size: 0.07 });
        g.add(sp.points);
        g.userData.tick = function (t) { sp.update(t); };
        slides.push(g); stage.add(g);
      })();

      /* slide 2: two interlocked gold rings + gem heart */
      (function () {
        var g = new T.Group();
        var r1 = new T.Mesh(new T.TorusGeometry(1.05, 0.14, 24, 96), L.MAT.gold());
        var r2 = new T.Mesh(new T.TorusGeometry(1.05, 0.14, 24, 96), L.MAT.gold());
        r1.rotation.set(0.5, 0.35, 0.2);
        r2.rotation.set(-0.5, -0.35, -0.2);
        r2.position.x = 0.5;
        var gem = new T.Mesh(L.heartGeometry({ depth: 0.5, bevelSize: 0.3, bevelThickness: 0.4, bevelSegments: 18, curveSegments: 48 }), L.MAT.gem());
        gem.scale.setScalar(0.55);
        gem.position.set(0.2, -0.1, 0.6);
        g.add(r1, r2, gem);
        g.userData.tick = function (t) {
          r1.rotation.z = t * 0.5; r2.rotation.z = -t * 0.5;
          gem.rotation.y = t * 0.7;
          gem.position.y = -0.1 + Math.sin(t) * 0.08;
        };
        slides.push(g); stage.add(g);
      })();

      /* slide 3: open envelope with letter */
      (function () {
        var g = new T.Group();
        var env = L.buildEnvelope({ w: 3.0, h: 1.9, letter: true, scale: 1.15 });
        env.setOpen(1);
        g.add(env.group);
        var sp = L.buildSparks(14, { rMin: 1.9, rMax: 2.6, size: 0.06 });
        g.add(sp.points);
        g.userData.tick = function (t) {
          env.update(t, 0, 0, 0.06);
          sp.update(t);
        };
        slides.push(g); stage.add(g);
      })();

      /* slide 4: neon tube heart */
      (function () {
        var g = new T.Group();
        var neon = L.buildNeonHeart({ scale: 0.10, tube: 0.085, intensity: 3.2 });
        g.add(neon.group);
        var sp = L.buildSparks(22, { rMin: 1.6, rMax: 2.4, size: 0.075, color: 0xff9fc4 });
        g.add(sp.points);
        g.userData.tick = function (t) {
          neon.glow.material.opacity = 0.13 + Math.sin(t * 2.2) * 0.05;
          sp.update(t);
        };
        slides.push(g); stage.add(g);
      })();

      var current = 0;
      function show(i) {
        current = ((i % slides.length) + slides.length) % slides.length;
        slides.forEach(function (g, idx) { g.visible = idx === current; });
      }
      show(0);

      window.Blocks3D = window.Blocks3D || {};
      window.Blocks3D.galleryShow = show;

      stage.onFrame(function (t) {
        var g = slides[current];
        if (!g) return;
        g.rotation.y = stage.smooth.x * 0.4 + Math.sin(t * 0.5) * 0.14;
        g.rotation.x = -stage.smooth.y * 0.22 + Math.sin(t * 0.62) * 0.05;
        g.position.y = Math.sin(t * 0.85) * 0.06;
        if (g.userData.tick) g.userData.tick(t);
      });
      container.classList.add("is-live");
    });
  })();

  /* ================================================================
     5. HUGS + FINAL — volumetric neon-glass heart (TubeGeometry along
     a mathematical heart curve), emissive glow, floating particles.
     Text stays as HTML on top of the canvas.
     ================================================================ */
  function neonScene(container, opts) {
    if (!container) return;
    opts = opts || {};
    L.whenVisible(container, function () {
      var stage = new L.Stage(container, { camZ: opts.camZ || 4.8, fov: 34, exposure: 1.15 });
      if (!stage.ok) return;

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
      container.classList.add("is-live");
    });
  }

  /* ================================================================
     5. HUGS — plush 3D teddy bear holding a puffy glossy red heart.
     ================================================================ */
  (function teddyScene() {
    var container = el("hug-3d");
    if (!container) return;
    L.whenVisible(container, function () {
      /* warm neutral studio light so the camel fur, navy cap and red visor
         keep their real colours instead of being washed pink by the default set */
      var stage = new L.Stage(container, { camZ: 7.2, camY: 0.08, fov: 36, exposure: 1.04, lights: false });
      if (!stage.ok) return;
      var key = new T.DirectionalLight(0xfff4e8, 2.2);
      key.position.set(4.5, 6.5, 7);
      var fill = new T.DirectionalLight(0xffd8c2, 1.0);
      fill.position.set(-5, 2.5, 4.5);
      var rim = new T.PointLight(0xff9fc4, 6, 14, 2);
      rim.position.set(-2.2, 3.2, -5);
      var back = new T.PointLight(0xffd0e2, 2.2, 10, 2);
      back.position.set(2.4, -2.2, -3.5);
      stage.scene.add(key, fill, rim, back, new T.AmbientLight(0x8a5a4a, 0.85));

      var bear = L.buildTeddyBear({});
      bear.group.scale.setScalar(0.95);
      bear.group.position.y = -0.24;
      stage.add(bear.group);
      var sparks = L.buildSparks(24, { rMin: 1.9, rMax: 2.9, size: 0.07, color: 0xffd0e2 });
      stage.add(sparks.points);
      stage.onFrame(function (t) {
        var sway = L.reduced ? 0.02 : 0.07;
        bear.group.rotation.y = stage.smooth.x * 0.3 + Math.sin(t * 0.5) * sway;
        bear.group.rotation.x = -stage.smooth.y * 0.16 + Math.sin(t * 0.62) * sway * 0.5;
        bear.group.position.y = -0.24 + Math.sin(t * 0.85) * (L.reduced ? 0.02 : 0.05);
        /* heart in front pulses gently */
        bear.heart.scale.setScalar(0.48 * (1 + Math.sin(t * 1.6) * 0.04));
        sparks.update(t);
      });
      container.classList.add("is-live");
    });
  })();

  /* reduced scale + camera pulled back so the whole heart is inside the canvas */
  neonScene(el("final-3d"), { scale: 0.095, tube: 0.078, camZ: 7.4, sparks: 34 });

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

    L.whenVisible(field, function () {
      var stage = new L.Stage(field, { camZ: 12, fov: 42, exposure: 1.0 });
      if (!stage.ok) return;
      game.stage = stage;
      game.heartGeo = L.smallHeartGeometry();
      game.bursts = new L.ParticleBurst(stage.scene, { life: 1.1, gravity: 1.8 });

      /* canvas on top, still clickable */
      stage.canvas.style.zIndex = "2";

      /* adjust spawn area when the field resizes */
      stage.onResize(function () {});

      var ray = new T.Raycaster();
      var ndc = new T.Vector2();
      stage.canvas.addEventListener("pointerdown", function (e) {
        if (!game.running || game.paused) return;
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
      }, { passive: true });

      /* forgiving cursor */
      stage.canvas.addEventListener("pointermove", function (e) {
        if (!game.running || game.paused) { stage.canvas.style.cursor = ""; return; }
        var rect = stage.canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1,
                -(((e.clientY - rect.top) / rect.height) * 2 - 1));
        ray.setFromCamera(ndc, stage.camera);
        stage.canvas.style.cursor = ray.intersectObjects(game.colliders, false).length ? "pointer" : "";
      }, { passive: true });

      stage.onFrame(function (t, dt) { game.update(t, dt); });

      game.ready = true;
      field.classList.add("is-live");

      /* a start() may have been requested before the scene was ready */
      if (game.running) {
        for (var i = 0; i < 5; i++) game.spawn();
      }
    });
  })();

  /* ================= done ================= */
})();
