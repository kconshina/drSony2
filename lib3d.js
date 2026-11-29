/* lib3d.js · shared procedural 3D core for webapp-visual.
   Everything — geometry, materials, textures, environment, lights — is
   generated mathematically in code. ZERO external assets (no images,
   textures, models or HDRI files). */
(function () {
  "use strict";
  if (!window.THREE) return;
  var T = window.THREE;

  var reduced = false;
  try { reduced = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) {}

  /* ================================================================
     Stage — a transparent (alpha:true, clearAlpha:0) WebGL stage
     bound to a container element. Handles renderer, PMREM environment,
     default lights, pointer tracking, resize, visibility and dispose.
     ================================================================ */
  function Stage(container, opts) {
    opts = opts || {};
    this.opts = opts;
    this.container = container;
    this.canvas = container ? container.querySelector("canvas") : null;
    this.frames = [];
    this.resizeHooks = [];
    this.visible = false;
    this.disposed = false;
    this.reduced = reduced;
    this.time = 0;
    this.pointer = new T.Vector2(0, 0);
    this.smooth = new T.Vector2(0, 0);
    this.ok = false;

    if (!this.container || !this.canvas) return;
    /* handy for debugging / pixel checks without exposing the whole module */
    this.container.__stage = this;

    try {
      this.renderer = new T.WebGLRenderer({
        canvas: this.canvas,
        alpha: true,                    /* transparent background … */
        antialias: opts.antialias !== false,
        preserveDrawingBuffer: true,    /* allows pixel readback / crisp shots */
        powerPreference: "high-performance"
      });
    } catch (e) {
      container.classList.add("is-fallback");
      return;
    }

    var r = this.renderer;
    r.setClearColor(0x000000, 0);       /* … with fully clear alpha */
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, opts.maxRatio || 2));
    r.outputColorSpace = T.SRGBColorSpace;
    r.toneMapping = T.ACESFilmicToneMapping;
    r.toneMappingExposure = opts.exposure || 1.15;

    this.scene = new T.Scene();
    this.scene.background = null;       /* no square frame, no seams */
    this.camera = new T.PerspectiveCamera(opts.fov || 35, 1, 0.1, 100);
    this.camera.position.set(0, opts.camY || 0, opts.camZ || 5);
    this.camera.lookAt(0, opts.lookY || 0, 0);

    /* procedural environment: RoomEnvironment → PMREM (no HDRI files) */
    this.envTexture = null;
    try {
      var pmrem = new T.PMREMGenerator(r);
      var room = new T.RoomEnvironment(r);
      this.envTexture = pmrem.fromScene(room, 0.04).texture;
      this.scene.environment = this.envTexture;
      if (room.dispose) room.dispose();
      pmrem.dispose();
    } catch (e) { this.envTexture = null; }

    if (opts.lights !== false) this.defaultLights();

    this._onMove = this._onMove.bind(this);
    window.addEventListener("pointermove", this._onMove, { passive: true });
    window.addEventListener("pointerdown", this._onMove, { passive: true });

    this._resize = this._resize.bind(this);
    if ("ResizeObserver" in window) {
      this._ro = new ResizeObserver(this._resize);
      this._ro.observe(this.container);
    } else {
      window.addEventListener("resize", this._resize);
    }
    window.addEventListener("orientationchange", this._resize);

    if ("IntersectionObserver" in window) {
      this._io = new IntersectionObserver(this._onIntersect.bind(this), { threshold: 0.02 });
      this._io.observe(this.container);
    } else {
      this.visible = true;
    }

    this._clock = new T.Clock();
    this.ok = true;
    this._resize();
    this._start();
    allStages.push(this);
  }

  var allStages = [];

  Stage.prototype.defaultLights = function () {
    var s = this.scene;
    var key = new T.DirectionalLight(0xfff4f8, 2.6);
    key.position.set(3.2, 4.6, 5.5);
    var rim = new T.SpotLight(0xff7ab0, 34, 18, Math.PI * 0.3, 0.5, 1.6);
    rim.position.set(-4.2, 2.4, 3.6);
    rim.target.position.set(0, 0.1, 0);
    var back = new T.PointLight(0xff1493, 10, 12, 2);
    back.position.set(0, -2.1, -2.4);
    var fill = new T.PointLight(0xffd0e2, 3.5, 10, 2);
    fill.position.set(2.6, -1.4, 3.4);
    s.add(key, rim, rim.target, back, fill, new T.AmbientLight(0x5a1430, 0.7));
  };

  Stage.prototype._onMove = function (e) {
    var rect = this.container.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    var x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    var y = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
    this.pointer.set(
      Math.max(-1.4, Math.min(1.4, x)),
      Math.max(-1.4, Math.min(1.4, y))
    );
    this.hover = x >= -1 && x <= 1 && y >= -1 && y <= 1;
  };

  Stage.prototype._onIntersect = function (entries) {
    var vis = entries[0].isIntersecting;
    if (vis === this.visible) return;
    this.visible = vis;
    if (vis) this._start(); else this._stop();
  };

  Stage.prototype._start = function () {
    if (!this.ok || this.disposed || !this.visible || this._looping) return;
    this._looping = true;
    var self = this;
    this.renderer.setAnimationLoop(function () {
      if (self.disposed || !self.visible) { self._looping = false; return; }
      var dt = Math.min(self._clock.getDelta(), 0.05);
      self.time += dt;
      self.smooth.lerp(self.pointer, 0.06);
      for (var i = 0; i < self.frames.length; i++) self.frames[i](self.time, dt, self);
      self.renderer.render(self.scene, self.camera);
    });
  };

  Stage.prototype._stop = function () {
    this._looping = false;
    if (this.renderer) this.renderer.setAnimationLoop(null);
  };

  Stage.prototype.onFrame = function (fn) { this.frames.push(fn); return this; };
  Stage.prototype.onResize = function (fn) { this.resizeHooks.push(fn); return this; };
  Stage.prototype.add = function (obj) { this.scene.add(obj); return obj; };

  Stage.prototype._resize = function () {
    if (!this.ok || this.disposed) return;
    var w = this.container.clientWidth;
    var h = this.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    for (var i = 0; i < this.resizeHooks.length; i++) this.resizeHooks[i](w, h, this);
  };

  Stage.prototype.dispose = function () {
    if (this.disposed) return;
    this.disposed = true;
    this._stop();
    window.removeEventListener("pointermove", this._onMove);
    window.removeEventListener("pointerdown", this._onMove);
    window.removeEventListener("resize", this._resize);
    window.removeEventListener("orientationchange", this._resize);
    if (this._ro) this._ro.disconnect();
    if (this._io) this._io.disconnect();
    disposeObject(this.scene);
    if (this.envTexture) this.envTexture.dispose();
    if (this.renderer) {
      this.renderer.dispose();
      if (this.renderer.forceContextLoss) this.renderer.forceContextLoss();
    }
    var i = allStages.indexOf(this);
    if (i > -1) allStages.splice(i, 1);
  };

  function disposeObject(root) {
    var seen = [];
    root.traverse(function (obj) {
      if (obj.geometry && seen.indexOf(obj.geometry) < 0) { seen.push(obj.geometry); obj.geometry.dispose(); }
      if (obj.material) {
        var mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach(function (m) {
          if (seen.indexOf(m) < 0) {
            seen.push(m);
            if (m.map) m.map.dispose();
            m.dispose();
          }
        });
      }
    });
  }

  /* ================================================================
     Lazy stage creation — the WebGL context is only created the first
     time the block scrolls into view (keeps context count low).
     ================================================================ */
  function whenVisible(el, cb) {
    if (!el) return;
    if (!("IntersectionObserver" in window)) { cb(); return; }
    var io = new IntersectionObserver(function (entries) {
      if (entries[0].isIntersecting) { io.disconnect(); cb(); }
    }, { threshold: 0.05 });
    io.observe(el);
  }

  /* ================================================================
     Materials (shared module singletons)
     ================================================================ */
  var MAT = {};

  /* crystal / glass pink */
  MAT.glass = function () {
    return MAT._glass || (MAT._glass = new T.MeshPhysicalMaterial({
      color: 0xff99aa,
      transmission: 0.95, opacity: 1, transparent: true,
      roughness: 0.05, metalness: 0.0,
      ior: 1.5, thickness: 1.5,
      specularIntensity: 1.0, clearcoat: 1.0, clearcoatRoughness: 0.05,
      emissive: 0x3a0016, emissiveIntensity: 0.7,
      attenuationColor: new T.Color(0xff4d8d), attenuationDistance: 1.6,
      envMapIntensity: 1.35, side: T.FrontSide
    }));
  };

  /* satin ribbon */
  MAT.ribbon = function () {
    return MAT._ribbon || (MAT._ribbon = new T.MeshPhysicalMaterial({
      color: 0xe84a7f, roughness: 0.35, metalness: 0.1,
      sheen: 1.0, sheenRoughness: 0.3, sheenColor: new T.Color(0xffc0cb),
      clearcoat: 0.3, clearcoatRoughness: 0.35,
      emissive: 0x2a0010, emissiveIntensity: 0.25,
      envMapIntensity: 1.4, side: T.DoubleSide
    }));
  };

  MAT.gold = function () {
    return MAT._gold || (MAT._gold = new T.MeshPhysicalMaterial({
      color: 0xf3d7a0, roughness: 0.22, metalness: 0.95,
      envMapIntensity: 1.6, side: T.DoubleSide
    }));
  };

  /* glossy ruby seal */
  MAT.ruby = function () {
    return MAT._ruby || (MAT._ruby = new T.MeshPhysicalMaterial({
      color: 0xd90429, roughness: 0.22, metalness: 0.05,
      clearcoat: 0.9, clearcoatRoughness: 0.06,
      emissive: 0x3a0008, emissiveIntensity: 0.3,
      envMapIntensity: 1.2, side: T.DoubleSide
    }));
  };

  /* procedurally generated pink paper gradient (canvas texture, no image file) */
  function paperTexture() {
    var c = document.createElement("canvas");
    c.width = c.height = 128;
    var x = c.getContext("2d");
    var g = x.createLinearGradient(0, 0, 128, 128);
    g.addColorStop(0, "#ffd6e5"); g.addColorStop(0.55, "#f8bbd0"); g.addColorStop(1, "#f48fb1");
    x.fillStyle = g; x.fillRect(0, 0, 128, 128);
    var r = x.createRadialGradient(64, 20, 4, 64, 24, 118);
    r.addColorStop(0, "rgba(255,255,255,.5)"); r.addColorStop(1, "rgba(255,255,255,0)");
    x.fillStyle = r; x.fillRect(0, 0, 128, 128);
    var t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace;
    return t;
  }

  /* matte pink paper / plastic (envelope body) with soft gradient */
  MAT.paper = function () {
    if (!MAT._paper) {
      MAT._paper = new T.MeshPhysicalMaterial({
        color: 0xffffff, roughness: 0.62, metalness: 0.0,
        clearcoat: 0.18, clearcoatRoughness: 0.6,
        sheen: 0.4, sheenColor: new T.Color(0xffd0de),
        envMapIntensity: 0.9, side: T.DoubleSide
      });
      MAT._paper.map = paperTexture();
      MAT._paper.needsUpdate = true;
    }
    return MAT._paper;
  };

  /* lighter flap paper tone */
  MAT.flap = function () {
    return MAT._flap || (MAT._flap = new T.MeshPhysicalMaterial({
      color: 0xf48fb1, roughness: 0.58, metalness: 0.0,
      clearcoat: 0.2, clearcoatRoughness: 0.55,
      envMapIntensity: 1.0, side: T.DoubleSide
    }));
  };

  /* pearl trim (flap edge) */
  MAT.pearl = function () {
    return MAT._pearl || (MAT._pearl = new T.MeshPhysicalMaterial({
      color: 0xfdf6ff, roughness: 0.25, metalness: 0.35,
      clearcoat: 1.0, clearcoatRoughness: 0.1,
      emissive: 0x3a2a44, emissiveIntensity: 0.12,
      envMapIntensity: 1.5, side: T.DoubleSide
    }));
  };

  /* white letter paper */
  MAT.letter = function () {
    return MAT._letter || (MAT._letter = new T.MeshPhysicalMaterial({
      color: 0xfff3f6, roughness: 0.7, metalness: 0.0,
      envMapIntensity: 0.8, side: T.DoubleSide
    }));
  };

  /* pink gem glass (pendants, small hearts) */
  MAT.gem = function () {
    return MAT._gem || (MAT._gem = new T.MeshPhysicalMaterial({
      color: 0xffc9dd, roughness: 0.05, metalness: 0.0,
      clearcoat: 1.0, clearcoatRoughness: 0.05,
      emissive: 0x4a0020, emissiveIntensity: 0.25,
      transparent: true, opacity: 0.88, envMapIntensity: 2.0, side: T.DoubleSide
    }));
  };

  /* soft additive core glow */
  MAT.coreGlow = function () {
    return MAT._core || (MAT._core = new T.MeshBasicMaterial({
      color: 0xff4d8d, transparent: true, opacity: 0.2,
      blending: T.AdditiveBlending, depthWrite: false, side: T.BackSide
    }));
  };

  /* glossy candy heart (game / swarm — cheap, no transmission) */
  var CANDY = ["#ff5f8f", "#ff2d6f", "#e01e5a", "#ff477e", "#c9184a"];
  MAT.candy = function (i) {
    var k = "candy" + (i || 0);
    return MAT[k] || (MAT[k] = new T.MeshPhysicalMaterial({
      color: new T.Color(CANDY[(i || 0) % CANDY.length]),
      roughness: 0.26, metalness: 0.0,
      clearcoat: 0.7, clearcoatRoughness: 0.16,
      emissive: 0x5a0018, emissiveIntensity: 0.42,
      envMapIntensity: 1.0, side: T.FrontSide
    }));
  };

  /* emissive neon tube */
  MAT.neon = function (color, intensity) {
    return new T.MeshStandardMaterial({
      color: 0x2a0010,
      emissive: color || 0xff8fb8,
      emissiveIntensity: intensity || 2.4,
      roughness: 0.4, metalness: 0.0
    });
  };

  MAT.neonGlow = function (color, opacity) {
    return new T.MeshBasicMaterial({
      color: color || 0xff4d8d, transparent: true,
      opacity: opacity == null ? 0.16 : opacity,
      blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide
    });
  };

  /* ================================================================
     Geometry
     ================================================================ */
  var geoCache = {};

  /* classic smooth heart outline (THREE.Shape + bezier curves) */
  function heartShape(scale) {
    var s = scale || 1;
    var shape = new T.Shape();
    shape.moveTo(0, -1.06 * s);
    /* slightly wider top control points + shallow center notch => no top artifact */
    shape.bezierCurveTo(-0.18 * s, -0.9 * s, -1.12 * s, -0.36 * s, -1.12 * s, 0.34 * s);
    shape.bezierCurveTo(-1.12 * s, 0.9 * s, -0.58 * s, 1.14 * s, 0, 0.72 * s);
    shape.bezierCurveTo(0.58 * s, 1.14 * s, 1.12 * s, 0.9 * s, 1.12 * s, 0.34 * s);
    shape.bezierCurveTo(1.12 * s, -0.36 * s, 0.18 * s, -0.9 * s, 0, -1.06 * s);
    return shape;
  }

  /* big plump heart: deep bevel, generous curve resolution */
  function heartGeometry(opts) {
    opts = opts || {};
    var key = "hg|" + [opts.depth || 0.62, opts.bevelSize || 0.35, opts.bevelThickness || 0.45,
      opts.bevelSegments || 24, opts.curveSegments || 64, opts.steps || 4, opts.scale || 1].join("_");
    if (geoCache[key]) return geoCache[key];
    var geo = new T.ExtrudeGeometry(heartShape(opts.scale || 1), {
      depth: opts.depth || 0.62,
      bevelEnabled: true,
      bevelSegments: opts.bevelSegments || 24,
      steps: opts.steps || 4,
      bevelSize: opts.bevelSize || 0.35,
      bevelThickness: opts.bevelThickness || 0.45,
      curveSegments: opts.curveSegments || 64
    });
    geo.center();
    geo.computeVertexNormals();
    geoCache[key] = geo;
    return geo;
  }

  /* lightweight heart for swarms / game */
  function smallHeartGeometry() {
    if (geoCache._small) return geoCache._small;
    var geo = new T.ExtrudeGeometry(heartShape(0.5), {
      depth: 0.3, bevelEnabled: true, bevelSegments: 5, steps: 1,
      bevelSize: 0.16, bevelThickness: 0.18, curveSegments: 24
    });
    geo.center();
    geo.computeVertexNormals();
    geoCache._small = geo;
    return geo;
  }

  function roundedRectShape(w, h, r) {
    var s = new T.Shape();
    var x = -w / 2, y = -h / 2;
    s.moveTo(x + r, y);
    s.lineTo(x + w - r, y);
    s.quadraticCurveTo(x + w, y, x + w, y + r);
    s.lineTo(x + w, y + h - r);
    s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    s.lineTo(x + r, y + h);
    s.quadraticCurveTo(x, y + h, x, y + h - r);
    s.lineTo(x, y + r);
    s.quadraticCurveTo(x, y, x + r, y);
    return s;
  }

  /* a real "1" glyph: base + stem + diagonal flag (single closed outline) */
  function digitOneShape() {
    var s = new T.Shape();
    s.moveTo(-0.34, -0.58);
    s.lineTo(0.34, -0.58);
    s.lineTo(0.34, -0.44);
    s.lineTo(0.12, -0.44);
    s.lineTo(0.12, 0.50);
    s.quadraticCurveTo(0.12, 0.56, 0.06, 0.55);
    s.lineTo(-0.12, 0.55);
    s.lineTo(-0.34, 0.37);
    s.lineTo(-0.34, 0.22);
    s.lineTo(-0.12, 0.38);
    s.lineTo(-0.12, -0.44);
    s.lineTo(-0.34, -0.44);
    s.closePath();
    return s;
  }

  /* extruded shape centred on z=0 (so it can sit inside the heart) */
  function extrudeCentered(shape, depth, bevelSize, bevelThickness, curveSegments) {
    var g = new T.ExtrudeGeometry(shape, {
      depth: depth,
      bevelEnabled: true,
      bevelSegments: 6,
      steps: 1,
      bevelSize: bevelSize == null ? 0.025 : bevelSize,
      bevelThickness: bevelThickness == null ? 0.03 : bevelThickness,
      curveSegments: curveSegments || 24
    });
    g.translate(0, 0, -depth / 2);
    g.computeVertexNormals();
    return g;
  }

  /* flat ring (letter "8" loop): ellipse outline with an elliptical hole */
  function ringShape(cx, cy, rx, ry, hx, hy) {
    var s = new T.Shape();
    s.absellipse(cx, cy, rx, ry, 0, Math.PI * 2, false, 0);
    var hole = new T.Path();
    hole.absellipse(cx, cy, hx, hy, 0, Math.PI * 2, true, 0);
    s.holes.push(hole);
    return s;
  }

  /* ================================================================
     Crystal heart with satin ribbon, bow and pendant
     ================================================================ */
  function buildCrystalHeart(opts) {
    opts = opts || {};
    var group = new T.Group();
    var geo = heartGeometry({ bevelSize: 0.2, bevelThickness: 0.25, bevelSegments: 24, curveSegments: 64 });

    var heart = new T.Mesh(geo, opts.material || MAT.glass());
    group.add(heart);

    var core = null;
    if (opts.core !== false) {
      core = new T.Mesh(geo, MAT.coreGlow());
      core.scale.setScalar(0.86);
      group.add(core);
    }

    var innerLight = new T.PointLight(0xff4d8d, 2.2, 5, 2);
    innerLight.position.set(0, -0.1, 0.4);
    group.add(innerLight);

    geo.computeBoundingBox();
    var bb = geo.boundingBox;
    var halfW = (bb.max.x - bb.min.x) / 2;
    var halfD = (bb.max.z - bb.min.z) / 2;
    var topY = bb.max.y;

    if (opts.wrap !== false) {
      var points = [];
      for (var i = 0; i < 26; i++) {
        var a = (i / 26) * Math.PI * 2;
        points.push(new T.Vector3(
          Math.cos(a) * halfW * 0.92,
          0.08 + Math.cos(a * 2) * 0.03,
          Math.sin(a) * halfD * 1.0
        ));
      }
      var curve = new T.CatmullRomCurve3(points, true, "catmullrom", 0.5);
      var wrap = new T.Mesh(new T.TubeGeometry(curve, 200, 0.065, 12, true), MAT.ribbon());
      wrap.scale.y = 1.35;
      group.add(wrap);
    }

    var bow = new T.Group();
    if (opts.bow !== false) {
      bow.position.set(0, topY - 0.48, halfD + 0.04);
      group.add(bow);

      function bowLoop(dir, layer) {
        var k = layer || 0;
        var outer = new T.Shape();
        outer.moveTo(0, 0);
        outer.bezierCurveTo(-0.1, 0.4, -0.5, 0.55, -0.78, 0.28);
        outer.bezierCurveTo(-0.98, 0.1, -0.85, -0.18, -0.55, -0.25);
        outer.bezierCurveTo(-0.3, -0.3, -0.1, -0.15, 0, 0);
        var hole = new T.Path();
        hole.moveTo(-0.16, 0.03);
        hole.bezierCurveTo(-0.2, 0.28, -0.46, 0.38, -0.64, 0.22);
        hole.bezierCurveTo(-0.78, 0.1, -0.7, -0.08, -0.5, -0.14);
        hole.bezierCurveTo(-0.34, -0.18, -0.2, -0.08, -0.16, 0.03);
        outer.holes.push(hole);
        var g = new T.ExtrudeGeometry(outer, {
          depth: 0.05, bevelEnabled: true, bevelSegments: 8, steps: 1,
          bevelSize: 0.022, bevelThickness: 0.022, curveSegments: 40
        });
        var s = k ? 0.65 : 0.9;
        var mesh = new T.Mesh(g, MAT.ribbon());
        mesh.scale.set(dir * s, s, s);
        mesh.rotation.z = -(k ? 0.5 : 0.42);
        mesh.rotation.y = -dir * (k ? 0.34 : 0.3);
        mesh.position.z = k ? -0.05 : 0;
        return mesh;
      }
      bow.add(bowLoop(1, 0), bowLoop(-1, 0), bowLoop(1, 1), bowLoop(-1, 1));

      var knot = new T.Mesh(new T.SphereGeometry(0.11, 24, 18), MAT.ribbon());
      knot.scale.set(1.2, 0.9, 0.9);
      knot.position.z = 0.05;
      bow.add(knot);

      function ribbonTail(dir) {
        var shape = new T.Shape();
        shape.moveTo(0, 0);
        shape.bezierCurveTo(-0.08, -0.18, -0.13, -0.4, -0.08, -0.6);
        shape.lineTo(0.02, -0.62);
        shape.bezierCurveTo(0.05, -0.4, 0.09, -0.18, 0.08, 0);
        var g = new T.ExtrudeGeometry(shape, {
          depth: 0.035, bevelEnabled: true, bevelSegments: 6, steps: 1,
          bevelSize: 0.016, bevelThickness: 0.016, curveSegments: 24
        });
        var mesh = new T.Mesh(g, MAT.ribbon());
        mesh.scale.set(dir * 0.95, 0.95, 0.95);
        mesh.position.set(dir * 0.07, -0.05, 0.1);
        mesh.rotation.z = -0.3;
        mesh.rotation.x = -0.12;
        return mesh;
      }
      bow.add(ribbonTail(1), ribbonTail(-1));

      /* pendant: tiny crystal heart on a gold ring */
      var pendant = new T.Group();
      pendant.position.set(0, -0.16, 0.16);
      bow.add(pendant);
      var ring = new T.Mesh(new T.TorusGeometry(0.04, 0.011, 10, 24), MAT.gold());
      ring.rotation.x = Math.PI / 2;
      pendant.add(ring);
      var chain = new T.Mesh(new T.CylinderGeometry(0.009, 0.009, 0.1, 8), MAT.gold());
      chain.position.y = -0.07;
      pendant.add(chain);
      var gemGeo = new T.ExtrudeGeometry(heartShape(0.12), {
        depth: 0.04, bevelEnabled: true, bevelSegments: 6, steps: 1,
        bevelSize: 0.018, bevelThickness: 0.018, curveSegments: 32
      });
      gemGeo.center();
      var gem = new T.Mesh(gemGeo, MAT.gem());
      gem.position.y = -0.18;
      pendant.add(gem);
    }

    var scale = opts.scale || 1;
    group.scale.setScalar(scale);
    return { group: group, heart: heart, core: core, bow: bow, innerLight: innerLight };
  }

  /* ================================================================
     Envelope: matte pink body + hinged flap + glossy ruby heart seal
     ================================================================ */
  function buildEnvelope(opts) {
    opts = opts || {};
    var W = opts.w || 2.4;
    var H = opts.h || 1.55;
    var group = new T.Group();

    /* body: a real beveled slab, with a clearly measured front face */
    var bodyDepth = 0.18, bodyBevel = 0.03;
    var bodyGeo = new T.ExtrudeGeometry(roundedRectShape(W, H, 0.12), {
      depth: bodyDepth, bevelEnabled: true, bevelSegments: 5, steps: 1,
      bevelSize: bodyBevel, bevelThickness: bodyBevel, curveSegments: 14
    });
    bodyGeo.translate(0, 0, -bodyDepth / 2);
    var frontZ = bodyDepth / 2 + bodyBevel;
    var body = new T.Mesh(bodyGeo, MAT.paper());
    group.add(body);

    /* front V-shaped pocket (flat, sits exactly on the front face) */
    var foldMat = new T.MeshStandardMaterial({
      color: 0xf6b3c8, roughness: 0.62, metalness: 0,
      side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1
    });
    var fold = new T.Shape();
    fold.moveTo(-W / 2 + 0.055, -H / 2 + 0.045);
    fold.lineTo(W / 2 - 0.055, -H / 2 + 0.045);
    fold.lineTo(0, -H * 0.02);
    fold.closePath();
    var foldMesh = new T.Mesh(new T.ShapeGeometry(fold), foldMat);
    foldMesh.position.z = frontZ + 0.004;
    group.add(foldMesh);

    /* soft crease lines: side seams + the V pocket */
    var creaseMat = new T.LineBasicMaterial({ color: 0x8a2a4a, transparent: true, opacity: 0.24 });
    var zc = frontZ + 0.012;
    var seamPts = [
      -W / 2 + 0.055, -H / 2 + 0.045, zc, 0, -H * 0.02, zc,
      W / 2 - 0.055, -H / 2 + 0.045, zc, 0, -H * 0.02, zc,
      -W / 2 + 0.02, -H / 2 + 0.06, zc, -W / 2 + 0.02, H / 2 - 0.06, zc,
      W / 2 - 0.02, -H / 2 + 0.06, zc, W / 2 - 0.02, H / 2 - 0.06, zc
    ];
    var seamGeo = new T.BufferGeometry();
    seamGeo.setAttribute("position", new T.BufferAttribute(new Float32Array(seamPts), 3));
    group.add(new T.LineSegments(seamGeo, creaseMat));

    /* hinged top flap, pivoting exactly on the top edge */
    var flapPivot = new T.Group();
    flapPivot.position.set(0, H / 2, frontZ + 0.006);
    group.add(flapPivot);

    var flapShape = new T.Shape();
    flapShape.moveTo(-W / 2 + 0.05, 0);
    flapShape.lineTo(W / 2 - 0.05, 0);
    flapShape.quadraticCurveTo(W * 0.16, -H * 0.22, 0, -H * 0.58);
    flapShape.quadraticCurveTo(-W * 0.16, -H * 0.22, -W / 2 + 0.05, 0);
    var flapGeo = new T.ExtrudeGeometry(flapShape, {
      depth: 0.05, bevelEnabled: true, bevelSegments: 4, steps: 1,
      bevelSize: 0.015, bevelThickness: 0.015, curveSegments: 24
    });
    var flapMesh = new T.Mesh(flapGeo, MAT.flap());
    flapPivot.add(flapMesh);

    /* pearl trim just behind the flap => clean light edge all around */
    var trim = new T.Mesh(flapGeo, MAT.pearl());
    trim.position.z = -0.012;
    trim.scale.set(1.024, 1.024, 1);
    flapPivot.add(trim);

    /* glossy ruby heart seal on the flap tip */
    var sealGeo = new T.ExtrudeGeometry(heartShape(0.17), {
      depth: 0.06, bevelEnabled: true, bevelSegments: 8, steps: 1,
      bevelSize: 0.028, bevelThickness: 0.028, curveSegments: 32
    });
    sealGeo.center();
    var seal = new T.Mesh(sealGeo, MAT.ruby());
    seal.position.set(0, -H * 0.54, 0.072);
    seal.scale.setScalar(opts.seal || 1);
    flapPivot.add(seal);

    /* the letter lives inside the slab; it rises out when the flap opens */
    var letter = null;
    if (opts.letter) {
      var lw = W * 0.82, lh = H * 0.74;
      var letterGeo = new T.ExtrudeGeometry(roundedRectShape(lw, lh, 0.05), {
        depth: 0.025, bevelEnabled: false, curveSegments: 8
      });
      letterGeo.translate(0, 0, -0.0125);
      letter = new T.Mesh(letterGeo, MAT.letter());
      letter.position.set(0, H * 0.02, frontZ - 0.055);
      group.add(letter);
    }

    var st = { open: 0, target: 0, hover: 0, hoverTarget: 0 };
    var scale = opts.scale || 1;
    group.scale.setScalar(scale);

    return {
      group: group, flapPivot: flapPivot, seal: seal, letter: letter, state: st,
      setOpen: function (v) { st.target = v; },
      setHover: function (v) { st.hoverTarget = v ? 1 : 0; },
      /* t: time, px/py: smoothed pointer (-1..1), float: bobbing amplitude */
      update: function (t, px, py, floatAmp) {
        st.open += (st.target - st.open) * 0.12;
        st.hover += (st.hoverTarget - st.hover) * 0.14;
        var o = st.open;
        flapPivot.rotation.x = -(o * 1.95 + st.hover * 0.16);
        if (letter) {
          letter.position.y = H * 0.02 + H * 0.52 * o;
          letter.position.z = frontZ - 0.055 + 0.02 * o;
          letter.rotation.x = -o * 0.05;
        }
        if (floatAmp) {
          group.position.y = (opts.y0 || 0) + Math.sin(t * 0.9 + (opts.phase || 0)) * floatAmp;
          group.rotation.y = (px || 0) * 0.35 + Math.sin(t * 0.5 + (opts.phase || 0)) * 0.07;
          group.rotation.x = -(py || 0) * 0.2 + Math.sin(t * 0.68) * 0.03;
        }
      }
    };
  }

  /* ================================================================
     Neon heart: TubeGeometry along a mathematical heart curve
     ================================================================ */
  function heartCurvePoints(scale) {
    var pts = [];
    var n = 110;
    for (var i = 0; i < n; i++) {
      var t = (i / n) * Math.PI * 2;
      var x = 16 * Math.pow(Math.sin(t), 3);
      var y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
      pts.push(new T.Vector3(x * scale, y * scale, 0));
    }
    return pts;
  }

  function buildNeonHeart(opts) {
    opts = opts || {};
    var scale = opts.scale || 0.085;
    var pts = heartCurvePoints(scale);
    /* centre the curve on origin */
    var minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity;
    pts.forEach(function (p) {
      if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
      if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
    });
    var cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    pts.forEach(function (p) { p.x -= cx; p.y -= cy; });

    var curve = new T.CatmullRomCurve3(pts, true, "catmullrom", 0.5);
    var tubeR = opts.tube || 0.075;
    var group = new T.Group();

    var core = new T.Mesh(
      new T.TubeGeometry(curve, 240, tubeR, 10, true),
      MAT.neon(opts.color || 0xffd0e2, opts.intensity || 3.0)
    );
    group.add(core);

    var glow = new T.Mesh(
      new T.TubeGeometry(curve, 240, tubeR * 2.8, 10, true),
      MAT.neonGlow(opts.glowColor || 0xff4d8d, opts.glowOpacity == null ? 0.14 : opts.glowOpacity)
    );
    group.add(glow);

    return { group: group, core: core, glow: glow };
  }

  /* ================================================================
     Sparks: soft gradient sprite made on a 2D canvas (no image files)
     ================================================================ */
  var _sparkTex = null;
  function sparkTexture() {
    if (_sparkTex) return _sparkTex;
    var c = document.createElement("canvas");
    c.width = c.height = 64;
    var ctx = c.getContext("2d");
    var g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.22, "rgba(255,196,222,0.9)");
    g.addColorStop(0.55, "rgba(255,77,141,0.35)");
    g.addColorStop(1, "rgba(255,77,141,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    _sparkTex = new T.CanvasTexture(c);
    _sparkTex.colorSpace = T.SRGBColorSpace;
    return _sparkTex;
  }

  function buildSparks(count, opts) {
    opts = opts || {};
    var n = count || 26;
    var pos = new Float32Array(n * 3);
    var rMin = opts.rMin || 1.7, rMax = opts.rMax || 2.6;
    for (var i = 0; i < n; i++) {
      var r = rMin + Math.random() * (rMax - rMin);
      var theta = Math.random() * Math.PI * 2;
      var phi = Math.acos(2 * Math.random() - 1);
      pos[i * 3] = Math.sin(phi) * Math.cos(theta) * r;
      pos[i * 3 + 1] = Math.cos(phi) * r * 0.85;
      pos[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * r * 0.55;
    }
    var geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.BufferAttribute(pos, 3));
    var mat = new T.PointsMaterial({
      size: opts.size || 0.08, map: sparkTexture(),
      transparent: true, opacity: 0.8, depthWrite: false,
      blending: T.AdditiveBlending, color: opts.color || 0xffc0d8,
      sizeAttenuation: true
    });
    var points = new T.Points(geo, mat);
    return {
      points: points, material: mat,
      update: function (t) {
        points.rotation.y = t * 0.07;
        points.rotation.z = Math.sin(t * 0.18) * 0.06;
        mat.opacity = 0.62 + Math.sin(t * 1.35) * 0.16;
      }
    };
  }

  /* ================================================================
     Floating particle burst (clicker swarm / game explosions)
     ================================================================ */
  function ParticleBurst(scene, opts) {
    opts = opts || {};
    this.scene = scene;
    this.items = [];
    this.geo = smallHeartGeometry();
    this.maxLife = opts.life || 1.1;
    this.gravity = opts.gravity == null ? 0.9 : opts.gravity;
  }
  ParticleBurst.prototype.spawn = function (origin, count, opts) {
    opts = opts || {};
    var n = count || 10;
    for (var i = 0; i < n; i++) {
      var m = new T.Mesh(this.geo, MAT.candy(Math.floor(Math.random() * 5)));
      var s = (opts.size || 0.5) * (0.6 + Math.random() * 0.8);
      m.scale.setScalar(s);
      m.position.copy(origin);
      m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      this.scene.add(m);
      var a = Math.random() * Math.PI * 2;
      var sp = (opts.speed || 2.2) * (0.5 + Math.random());
      this.items.push({
        mesh: m, life: 0,
        vx: Math.cos(a) * sp * 0.7,
        vy: Math.abs(Math.sin(a)) * sp + 1.4,
        vz: (Math.random() - 0.5) * 1.2,
        rx: (Math.random() - 0.5) * 6,
        ry: (Math.random() - 0.5) * 6
      });
    }
  };
  ParticleBurst.prototype.update = function (dt) {
    for (var i = this.items.length - 1; i >= 0; i--) {
      var p = this.items[i];
      p.life += dt;
      var k = p.life / this.maxLife;
      if (k >= 1) {
        this.scene.remove(p.mesh);
        this.items.splice(i, 1);
        continue;
      }
      p.vy -= this.gravity * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.mesh.rotation.x += p.rx * dt;
      p.mesh.rotation.y += p.ry * dt;
      p.mesh.scale.setScalar(p.mesh.scale.x * (1 - dt * 0.9));
      p.mesh.visible = k < 0.85;
    }
  };
  ParticleBurst.prototype.clear = function () {
    for (var i = 0; i < this.items.length; i++) this.scene.remove(this.items[i].mesh);
    this.items.length = 0;
  };

  /* ================================================================
     Volumetric "18" inside the glass heart.
     Generated on a CanvasTexture (no font files / images). Golden-pink
     with glow; sits inside the heart so it shines through the glass.
     (Requirement allows CanvasTexture-on-plane OR ExtrudeGeometry text;
      swap `useExtrude` for real 3D-letter extrusion when a font is given.)
     ================================================================ */
  /* ================================================================
     Real volumetric 3D "18" (not a flat image, no skew / no tilt).
     "1" = extruded rounded bar + base; "8" = two stacked TorusGeometry
     rings; golden-pearl MeshPhysicalMaterial. Added to the heart group.
     ================================================================ */
  function buildNumber18(opts) {
    opts = opts || {};
    var size = opts.size || 2.0;
    var k = size / 2.0;

    var mat = new T.MeshPhysicalMaterial({
      color: 0xffc247, metalness: 0.55, roughness: 0.20,
      emissive: 0xff9d00, emissiveIntensity: 0.55,
      clearcoat: 1.0, clearcoatRoughness: 0.06, envMapIntensity: 1.4, side: T.DoubleSide
    });

    var number18Group = new T.Group();

    /* ---- digit "1": one clean extruded glyph with base and flag ---- */
    var oneGeo = extrudeCentered(digitOneShape(), 0.26, 0.028, 0.032, 24);
    var one = new T.Mesh(oneGeo, mat);
    one.position.x = -0.52 * k;
    one.scale.setScalar(k);
    number18Group.add(one);

    /* ---- digit "8": two bevelled, flat loops (real enclosed counters) ---- */
    var topGeo = extrudeCentered(ringShape(0, 0, 0.30, 0.33, 0.16, 0.19), 0.26, 0.028, 0.032, 32);
    var botGeo = extrudeCentered(ringShape(0, 0, 0.32, 0.35, 0.17, 0.20), 0.26, 0.028, 0.032, 32);
    var topLoop = new T.Mesh(topGeo, mat);
    topLoop.position.set(0.44 * k, 0.30 * k, 0);
    topLoop.scale.setScalar(k);
    var botLoop = new T.Mesh(botGeo, mat);
    botLoop.position.set(0.44 * k, -0.30 * k, 0);
    botLoop.scale.setScalar(k);
    number18Group.add(topLoop, botLoop);

    /* a rounded waist bridge makes the two loops read as a single "8" */
    var bridge = new T.Mesh(new T.SphereGeometry(0.19 * k, 24, 16), mat);
    bridge.scale.set(1.0, 0.62, 0.72);
    bridge.position.set(0.44 * k, 0, 0);
    number18Group.add(bridge);

    /* centre + no tilt/skew; sits inside the heart at z=0, moves with it */
    number18Group.position.z = opts.z != null ? opts.z : 0;
    number18Group.name = "number18";
    return number18Group;
  }

  /* ================================================================
     Plush 3D teddy bear (Sphere + Capsule, velvety), holding a puffy
     glossy red heart. Warm camel-beige + lighter snout. No assets.
     ================================================================ */
  function buildTeddyBear(opts) {
    opts = opts || {};
    var T = window.THREE;

    /* soft plush materials: warm camel fur, cream snout, glossy black eyes */
    var fur = new T.MeshPhysicalMaterial({
      color: opts.fur || 0xc68b59, roughness: 0.92, metalness: 0.0,
      sheen: 0.55, sheenColor: new T.Color(0xffd9b8), sheenRoughness: 0.75,
      envMapIntensity: 0.8
    });
    var snoutMat = new T.MeshStandardMaterial({ color: opts.snout || 0xf3d5b5, roughness: 0.88, metalness: 0.0 });
    var earPink = new T.MeshStandardMaterial({ color: 0xf7b9cc, roughness: 0.9, metalness: 0.0 });
    var dark = new T.MeshStandardMaterial({ color: 0x4a2a18, roughness: 0.8, metalness: 0.0 });
    var noseMat = new T.MeshPhysicalMaterial({
      color: 0x2a1710, roughness: 0.1, metalness: 0.0,
      clearcoat: 1.0, clearcoatRoughness: 0.05
    });
    var eyeMat = new T.MeshPhysicalMaterial({
      color: 0x0b0b0b, roughness: 0.07, metalness: 0.0,
      clearcoat: 1.0, clearcoatRoughness: 0.03
    });
    var hiMat = new T.MeshBasicMaterial({ color: 0xffffff });
    var blushMat = new T.MeshBasicMaterial({ color: 0xff5f86, transparent: true, opacity: 0.55, depthWrite: false });

    var group = new T.Group();

    function sphere(r, mat, x, y, z, sx, sy, sz, ws, hs) {
      var m = new T.Mesh(new T.SphereGeometry(r, ws || 28, hs || 22), mat);
      m.position.set(x, y, z);
      if (sx != null) m.scale.set(sx, sy, sz);
      group.add(m);
      return m;
    }
    function capsuleBetween(a, b, r, mat) {
      var dir = new T.Vector3().subVectors(b, a);
      var len = dir.length();
      var m = new T.Mesh(new T.CapsuleGeometry(r, Math.max(0.02, len - 2 * r), 8, 18), mat);
      m.position.copy(a).add(b).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), dir.normalize());
      group.add(m);
      return m;
    }

    /* body + head: overlapping plush spheres, no visible seams */
    sphere(0.92, fur, 0, -0.18, 0, 1.0, 1.12, 0.90, 36, 28);
    sphere(0.74, fur, 0, 1.12, 0.02, 1.0, 1.0, 1.0, 36, 28);

    /* ears with pink inner inserts */
    sphere(0.25, fur, -0.70, 1.55, 0.02, 1.0, 0.96, 0.72, 24, 18);
    sphere(0.25, fur, 0.70, 1.55, 0.02, 1.0, 0.96, 0.72, 24, 18);
    sphere(0.14, earPink, -0.70, 1.55, 0.16, 1.0, 0.90, 0.45, 20, 16);
    sphere(0.14, earPink, 0.70, 1.55, 0.16, 1.0, 0.90, 0.45, 20, 16);

    /* cream snout, glossy nose, smile */
    sphere(0.33, snoutMat, 0, 1.00, 0.52, 1.05, 0.82, 0.72, 28, 22);
    sphere(0.10, noseMat, 0, 1.09, 0.76, 1.20, 0.82, 0.90, 20, 16);
    sphere(0.022, hiMat, -0.03, 1.12, 0.848, 1, 1, 1, 10, 8);
    var mouth = new T.Mesh(new T.TorusGeometry(0.075, 0.012, 8, 24, Math.PI), dark);
    mouth.position.set(0, 0.94, 0.79);
    mouth.rotation.z = Math.PI;
    group.add(mouth);

    /* eyes sit ON the head surface (not buried), with catchlights in front */
    sphere(0.085, eyeMat, -0.255, 1.23, 0.665, 1, 1, 1, 22, 18);
    sphere(0.085, eyeMat, 0.255, 1.23, 0.665, 1, 1, 1, 22, 18);
    sphere(0.022, hiMat, -0.230, 1.258, 0.748, 1, 1, 1, 10, 8);
    sphere(0.022, hiMat, 0.280, 1.258, 0.748, 1, 1, 1, 10, 8);

    /* cheek blush as small soft domes, pushed onto the fur surface */
    sphere(0.12, blushMat, -0.44, 1.00, 0.635, 1.0, 0.68, 0.22, 18, 14);
    sphere(0.12, blushMat, 0.44, 1.00, 0.635, 1.0, 0.68, 0.22, 18, 14);

    /* arms wrap around the heart; paws grip its left/right sides */
    capsuleBetween(new T.Vector3(-0.62, 0.24, 0.18), new T.Vector3(-0.56, -0.10, 1.08), 0.18, fur);
    capsuleBetween(new T.Vector3(0.62, 0.24, 0.18), new T.Vector3(0.56, -0.10, 1.08), 0.18, fur);
    sphere(0.17, fur, -0.56, -0.10, 1.12, 1.0, 0.94, 0.84, 24, 18);
    sphere(0.17, fur, 0.56, -0.10, 1.12, 1.0, 0.94, 0.84, 24, 18);
    sphere(0.075, snoutMat, -0.56, -0.10, 1.245, 1.05, 0.85, 0.30, 16, 12);
    sphere(0.075, snoutMat, 0.56, -0.10, 1.245, 1.05, 0.85, 0.30, 16, 12);

    /* legs + cream foot pads */
    capsuleBetween(new T.Vector3(-0.42, -0.82, 0.12), new T.Vector3(-0.48, -1.48, 0.30), 0.25, fur);
    capsuleBetween(new T.Vector3(0.42, -0.82, 0.12), new T.Vector3(0.48, -1.48, 0.30), 0.25, fur);
    sphere(0.17, snoutMat, -0.48, -1.53, 0.52, 1.10, 0.90, 0.35, 18, 14);
    sphere(0.17, snoutMat, 0.48, -1.53, 0.52, 1.10, 0.90, 0.35, 18, 14);
    sphere(0.17, fur, 0, -0.55, -0.78, 1.0, 1.0, 0.8, 18, 14);

    /* puffy glossy ruby-red heart held against the chest */
    var heartMat = new T.MeshPhysicalMaterial({
      color: 0xd90429, roughness: 0.22, metalness: 0.0,
      clearcoat: 1.0, clearcoatRoughness: 0.06,
      emissive: 0x3a0008, emissiveIntensity: 0.28, envMapIntensity: 1.15
    });
    var heartGeo = heartGeometry({
      depth: 0.36, bevelSize: 0.22, bevelThickness: 0.28,
      bevelSegments: 18, curveSegments: 48
    });
    var heart = new T.Mesh(heartGeo, heartMat);
    heart.scale.setScalar(0.48);
    heart.position.set(0, -0.10, 0.98);
    group.add(heart);

    /* ---------------- F1 champion cap (Max Verstappen style) ---------------- */
    var cap = new T.Group();
    cap.position.set(0, 1.62, 0);
    cap.rotation.x = -0.05;
    var capBlue = new T.MeshPhysicalMaterial({
      color: 0x0a1a4a, roughness: 0.42, metalness: 0.08,
      clearcoat: 0.45, clearcoatRoughness: 0.28, envMapIntensity: 1.15
    });
    var capRed = new T.MeshPhysicalMaterial({
      color: 0xc1122f, roughness: 0.42, metalness: 0.05,
      clearcoat: 0.45, clearcoatRoughness: 0.25, envMapIntensity: 0.9
    });
    var capRedLight = new T.MeshStandardMaterial({ color: 0xe8395a, roughness: 0.42, metalness: 0.08 });
    var capGold = new T.MeshPhysicalMaterial({
      color: 0xffd66b, roughness: 0.20, metalness: 0.80,
      clearcoat: 0.85, clearcoatRoughness: 0.07,
      emissive: 0x4a3500, emissiveIntensity: 0.20, envMapIntensity: 1.7
    });

    /* navy dome + fitted band */
    var crown = new T.Mesh(new T.SphereGeometry(0.64, 40, 24, 0, Math.PI * 2, 0, Math.PI / 2), capBlue);
    crown.scale.y = 0.78;
    crown.position.y = 0.05;
    cap.add(crown);
    var band = new T.Mesh(new T.CylinderGeometry(0.635, 0.648, 0.16, 40), capBlue);
    band.position.y = 0.02;
    cap.add(band);
    var bandLine = new T.Mesh(new T.TorusGeometry(0.641, 0.013, 8, 60), capRed);
    bandLine.position.y = -0.052;
    bandLine.rotation.x = Math.PI / 2;
    cap.add(bandLine);

    /* wide curved red visor: solid half-disc with bent-down sides + rounded edge */
    var brimGroup = new T.Group();
    brimGroup.position.set(0, -0.085, 0.44);
    brimGroup.rotation.x = 0.22;
    var brimGeo = new T.CylinderGeometry(0.72, 0.74, 0.07, 56, 1, false, -Math.PI / 2, Math.PI);
    var brimPos = brimGeo.attributes.position;
    for (var bi = 0; bi < brimPos.count; bi++) {
      var bx = brimPos.getX(bi);
      var bz = brimPos.getZ(bi);
      brimPos.setY(bi, brimPos.getY(bi) - 0.15 * Math.pow(bx / 0.74, 2) - 0.05 * Math.pow(Math.max(0, bz) / 0.74, 2));
    }
    brimGeo.computeVertexNormals();
    var brim = new T.Mesh(brimGeo, capRed);
    brimGroup.add(brim);
    var edgePts = [];
    for (var ea = -Math.PI / 2; ea <= Math.PI / 2 + 0.001; ea += Math.PI / 32) {
      var ex = Math.sin(ea) * 0.74;
      var ez = Math.cos(ea) * 0.74;
      edgePts.push(new T.Vector3(ex, -0.15 * Math.pow(ex / 0.74, 2) - 0.05 * Math.pow(Math.max(0, ez) / 0.74, 2), ez));
    }
    var brimEdge = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(edgePts), 56, 0.032, 8, false), capRedLight);
    brimGroup.add(brimEdge);
    cap.add(brimGroup);

    /* golden 3D "1" patch on the front of the crown */
    var logo = new T.Mesh(extrudeCentered(digitOneShape(), 0.035, 0.006, 0.006, 12), capGold);
    logo.scale.setScalar(0.34);
    logo.position.set(0, 0.20, 0.605);
    logo.rotation.x = -0.30;
    cap.add(logo);

    /* tiny top button */
    var capButton = new T.Mesh(new T.SphereGeometry(0.038, 16, 12), capGold);
    capButton.position.set(0, 0.552, 0);
    cap.add(capButton);

    group.add(cap);

    return { group: group, heart: heart, cap: cap };
  }

  /* ================================================================
     Export
     ================================================================ */
  window.Lib3D = {
    reduced: reduced,
    Stage: Stage,
    whenVisible: whenVisible,
    MAT: MAT,
    heartShape: heartShape,
    heartGeometry: heartGeometry,
    smallHeartGeometry: smallHeartGeometry,
    roundedRectShape: roundedRectShape,
    buildNumber18: buildNumber18,
    buildTeddyBear: buildTeddyBear,
    buildCrystalHeart: buildCrystalHeart,
    buildEnvelope: buildEnvelope,
    buildNeonHeart: buildNeonHeart,
    buildSparks: buildSparks,
    ParticleBurst: ParticleBurst,
    sparkTexture: sparkTexture,
    disposeAll: function () { allStages.slice().forEach(function (s) { s.dispose(); }); }
  };

  window.addEventListener("pagehide", function () {
    window.Lib3D.disposeAll();
  }, { once: true });
})();
