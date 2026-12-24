/* lib3d.js · shared 3D core for webapp-visual.
   Geometry, materials, textures, environment and lights are generated
   procedurally in code (no image/texture/HDRI files). The only external
   3D assets are embedded as Base64 Data URLs: stitch-data.js
   (window.STITCH_GLB_BASE64) parsed by blocks3d.js and heart-data.js
   (window.HEART_GLB_BASE64) parsed by heart3d.js via GLTFLoader.parse —
   both work on file:// with zero network requests. */
(function () {
  "use strict";
  if (!window.THREE) return;
  var T = window.THREE;

  var reduced = false;
  try { reduced = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) {}

  /* ================================================================
     Mobile / low-power detection (shared by every 3D module):
     Android / iOS user agent or a viewport narrower than 768 px.
     On such devices every stage renders at pixel ratio 1 without MSAA
     or shadow maps, and glossy materials use the lighter
     MeshStandardMaterial instead of MeshPhysicalMaterial.
     ================================================================ */
  function detectMobile() {
    var ua = (navigator && navigator.userAgent) || "";
    return /Android|iPhone|iPad|iPod/i.test(ua) || (window.innerWidth || 0) < 768;
  }
  var isMobile = detectMobile();

  /* ================================================================
     Material helper: MeshPhysicalMaterial on desktop, lightweight
     MeshStandardMaterial on phones. Physical-only extensions
     (clearcoat, sheen, ior, specular) are dropped on mobile and the
     glossy / saturated look is preserved through envMapIntensity.
     ================================================================ */
  var MOBILE_ENV_BOOST = 1.15;
  function makeGlossyMaterial(params) {
    if (!isMobile) return new T.MeshPhysicalMaterial(params);
    var std = {};
    for (var key in params) {
      if (!Object.prototype.hasOwnProperty.call(params, key)) continue;
      if (key === "clearcoat" || key === "clearcoatRoughness" ||
          key === "sheen" || key === "sheenColor" || key === "sheenRoughness" ||
          key === "ior" || key === "specularIntensity" || key === "specularColor" ||
          key === "transmission" || key === "thickness" ||
          key === "attenuationColor" || key === "attenuationDistance") continue;
      std[key] = params[key];
    }
    var baseEnv = params.envMapIntensity != null ? params.envMapIntensity : 1.0;
    std.envMapIntensity = Math.min(2.6, baseEnv * MOBILE_ENV_BOOST);
    return new T.MeshStandardMaterial(std);
  }

  /* mark cached / singleton resources so Stage.dispose() never frees them */
  function markShared(obj) {
    if (obj) { try { obj.__shared = true; } catch (e) {} }
    return obj;
  }

  /* ================================================================
     Shared procedural environment.
     RoomEnvironment → PMREM is baked EXACTLY ONCE per page load. The
     resulting CubeUV half-float atlas is read back into a CPU buffer and
     every stage wraps that same buffer in its own lightweight DataTexture
     (each WebGL context uploads it once, but the costly PMREM generation
     and blur passes never run again). No HDRI or image files are used.
     ================================================================ */
  var sharedEnv = { ready: false, data: null, width: 0, height: 0 };

  function createSharedEnvTexture() {
    var tex = new T.DataTexture(sharedEnv.data, sharedEnv.width, sharedEnv.height, T.RGBAFormat, T.HalfFloatType);
    tex.name = "SharedRoomEnvironmentPMREM";
    tex.mapping = T.CubeUVReflectionMapping;
    tex.minFilter = T.LinearFilter;
    tex.magFilter = T.LinearFilter;
    tex.generateMipmaps = false;
    tex.flipY = false;
    tex.colorSpace = T.LinearSRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  function acquireEnvironment(renderer) {
    if (sharedEnv.ready) return createSharedEnvTexture();
    try {
      var pmrem = new T.PMREMGenerator(renderer);
      var room = new T.RoomEnvironment(renderer);
      var target = pmrem.fromScene(room, 0.04);
      var width = target.width;
      var height = target.height;
      var data = new Uint16Array(width * height * 4);
      renderer.readRenderTargetPixels(target, 0, 0, width, height, data);
      if (room.dispose) room.dispose();
      pmrem.dispose();
      target.dispose();
      var nonZero = false;
      for (var i = 0; i < data.length; i += 64) {
        if (data[i] !== 0) { nonZero = true; break; }
      }
      if (nonZero) {
        sharedEnv.data = data;
        sharedEnv.width = width;
        sharedEnv.height = height;
        sharedEnv.ready = true;
        return createSharedEnvTexture();
      }
    } catch (e) { /* fall through to the per-renderer fallback */ }

    /* Fallback for environments where half-float readback is unavailable */
    var fbPmrem = new T.PMREMGenerator(renderer);
    var fbRoom = new T.RoomEnvironment(renderer);
    var fbTarget = fbPmrem.fromScene(fbRoom, 0.04);
    if (fbRoom.dispose) fbRoom.dispose();
    fbPmrem.dispose();
    return fbTarget.texture;
  }

  /* ================================================================
     Stage — a transparent (alpha:true, clearAlpha:0) WebGL stage
     bound to a container element. Handles renderer, shared environment,
     default lights, pointer tracking, resize, visibility, active-slide
     gating, first-render readiness and dispose.
     ================================================================ */
  function Stage(container, opts) {
    opts = opts || {};
    this.opts = opts;
    this.container = container;
    if (!container) return;
    /* Every Stage owns a fresh canvas: when a slide is closed its stage is
       disposed (WebGL context lost, canvas removed) and re-entering the slide
       boots a brand-new stage on a brand-new canvas, so no stale pointer
       listeners or lost contexts can survive. */
    var canvas = container.querySelector("canvas");
    if (!canvas) {
      canvas = document.createElement("canvas");
      container.appendChild(canvas);
    }
    this.canvas = canvas;
    this.frames = [];
    this.readyHooks = [];
    this.resizeHooks = [];
    this.disposeHooks = [];
    this.visible = false;
    this.slideActive = true;
    this.disposed = false;
    this.reduced = reduced;
    this.time = 0;
    this.pointer = new T.Vector2(0, 0);
    this.smooth = new T.Vector2(0, 0);
    this.ok = false;
    this._looping = false;
    this._readyFired = false;

    /* handy for debugging / pixel checks without exposing the whole module */
    this.container.__stage = this;

    try {
      this.renderer = new T.WebGLRenderer({
        canvas: this.canvas,
        alpha: true,                    /* transparent background … */
        antialias: opts.antialias !== false && !isMobile, /* no MSAA on phones */
        preserveDrawingBuffer: true,    /* allows pixel readback / crisp shots */
        powerPreference: "high-performance"
      });
    } catch (e) {
      container.classList.add("is-fallback");
      return;
    }

    var r = this.renderer;
    r.setClearColor(0x000000, 0);       /* … with fully clear alpha */
    r.setPixelRatio(isMobile ? 1 : Math.min(window.devicePixelRatio || 1, 1.5));
    r.shadowMap.enabled = false;        /* no shadow passes on any device */
    r.outputColorSpace = T.SRGBColorSpace;
    r.toneMapping = T.ACESFilmicToneMapping;
    r.toneMappingExposure = opts.exposure || 1.15;

    this.scene = new T.Scene();
    this.scene.background = null;       /* no square frame, no seams */
    this.camera = new T.PerspectiveCamera(opts.fov || 35, 1, 0.1, 100);
    this.camera.position.set(0, opts.camY || 0, opts.camZ || 5);
    this.camera.lookAt(0, opts.lookY || 0, 0);

    /* shared cached procedural environment (see acquireEnvironment) */
    this.envTexture = null;
    try {
      this.envTexture = acquireEnvironment(r);
      if (this.envTexture) this.scene.environment = this.envTexture;
    } catch (e) { this.envTexture = null; }

    if (opts.lights !== false) this.defaultLights();

    /* Render-on-demand gate: only stages inside the active slide may run */
    this.screen = this.container.closest ? this.container.closest(".screen") : null;
    this.slideActive = !this.screen || this.screen.classList.contains("is-active");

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
    allStages.push(this);
    this._start();
  }

  var allStages = [];

  /* ================================================================
     Scene lifecycle — one Scene per 3D block, bound to its .screen.
     A scene is booted only when its slide becomes active (or by the
     idle warm-up after the first screen is ready). When the user leaves
     the slide the stage is hard-stopped and disposed: WebGL context,
     geometry, materials and textures are released; coming back simply
     boots the scene again from the embedded Base64 source.
     ================================================================ */
  var scenes = [];

  function Scene(container, bootFn, opts) {
    opts = opts || {};
    this.container = container;
    this.screen = container && container.closest ? container.closest(".screen") : null;
    this.bootFn = bootFn;
    this.name = opts.name || "";
    this.stage = null;
    this.booted = false;
    this.active = false;
    this.visited = false;
  }
  Scene.prototype.isActive = function () {
    return !this.screen || this.screen.classList.contains("is-active");
  };
  Scene.prototype.boot = function () {
    if (this.booted) return this.stage;
    this.booted = true;
    var st = null;
    try { st = this.bootFn(this) || null; } catch (e) {
      if (window.console && console.error) console.error(e);
      st = null;
    }
    if (st && st.ok === false) st = null;
    this.stage = st;
    if (!st) this.booted = false;
    return st;
  };
  Scene.prototype.activate = function () {
    this.active = true;
    this.visited = true;
    var st = this.boot();
    if (st && st.ensureRunning) st.ensureRunning();
  };
  Scene.prototype.deactivate = function () {
    this.active = false;
    var st = this.stage;
    this.stage = null;
    this.booted = false;
    if (st) {
      try { st.dispose(); } catch (e) { if (window.console && console.error) console.error(e); }
    }
  };
  /* background warm-up: build the stage + parse the GLB of the NEXT 3D slide
     while it is still hidden, so navigating there later is instant. Only one
     hidden stage is kept alive at a time (budget phones have little memory);
     the render loop stays off because Stage.slideActive is false for a
     hidden screen. */
  var warmScene = null;
  Scene.prototype.warm = function () {
    if (this.visited || this.booted || this.isActive() || document.hidden) return;
    if (warmScene && warmScene !== this && !warmScene.active && warmScene.booted) {
      var old = warmScene;
      warmScene = null;
      old.booted = false;
      var oldStage = old.stage;
      old.stage = null;
      if (oldStage) {
        try { oldStage.dispose(); } catch (e) { if (window.console && console.error) console.error(e); }
      }
    }
    this.boot();
    if (this.booted) warmScene = this;
  };
  Scene.prototype.releaseWarm = function () {
    if (this.active || !this.booted) return;
    this.booted = false;
    var st = this.stage;
    this.stage = null;
    if (warmScene === this) warmScene = null;
    if (st) {
      try { st.dispose(); } catch (e) { if (window.console && console.error) console.error(e); }
    }
  };

  var syncHooks = [];
  function onSync(fn) { if (typeof fn === "function") syncHooks.push(fn); }

  var initialSyncQueued = false;
  function queueInitialSync() {
    if (initialSyncQueued) return;
    initialSyncQueued = true;
    var run = function () { initialSyncQueued = false; syncActiveStages(); };
    /* scripts at the end of <body> run while readyState is still "loading";
       the very first sync happens right after the document is parsed */
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", run);
    } else {
      setTimeout(run, 0);
    }
  }

  function defineScene(container, bootFn, opts) {
    var scene = new Scene(container, bootFn, opts);
    scenes.push(scene);
    queueInitialSync();
    return scene;
  }

  function syncScenes() {
    for (var i = 0; i < scenes.length; i++) {
      var sc = scenes[i];
      var on = sc.isActive();
      if (on && !sc.active) sc.activate();
      else if (!on && sc.active) sc.deactivate();
    }
    if (warmScene && warmScene.active) warmScene = null;
  }

  /* Start/stop rendering on every stage according to the active slide.
     Called by the deck navigation right after the slide classes change. */
  function syncActiveStages() {
    for (var i = 0; i < allStages.length; i++) {
      var st = allStages[i];
      st.setSlideActive(!st.screen || st.screen.classList.contains("is-active"));
    }
    syncScenes();
    var hooks = syncHooks.slice();
    for (var h = 0; h < hooks.length; h++) {
      try { hooks[h](); } catch (e) { if (window.console && console.error) console.error(e); }
    }
  }

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", function () {
      for (var i = 0; i < allStages.length; i++) {
        var st = allStages[i];
        if (document.hidden) st._stop();
        else if (st.visible && st.slideActive) st._start();
      }
    });
  }

  /* ================================================================
     First-screen readiness (splash heart's very first rendered frame).
     Used to defer every other scene / data script so the page opens
     instantly and only the crystal heart is parsed at start-up.
     ================================================================ */
  var firstReady = false;
  var firstReadyCbs = [];
  function markFirstReady() {
    if (firstReady) return;
    firstReady = true;
    var cbs = firstReadyCbs.slice();
    firstReadyCbs.length = 0;
    for (var i = 0; i < cbs.length; i++) {
      try { cbs[i](); } catch (e) { if (window.console && console.error) console.error(e); }
    }
  }
  function onFirstReady(fn) {
    if (firstReady) fn();
    else firstReadyCbs.push(fn);
  }

  /* ================================================================
     Lazy data scripts: the big Base64 model bundles (F1 11 MB, Stitch
     5.8 MB, ruby 21 KB) are NOT included as blocking <script> tags in
     index.html. They are injected on demand (idle warm-up or slide
     activation) and parsed locally — still zero network requests for
     the 3D assets themselves.
     ================================================================ */
  var dataScripts = {};
  function loadDataScript(globalName, src, cb) {
    if (window[globalName]) { cb(null); return; }
    var entry = dataScripts[src];
    if (!entry) {
      entry = dataScripts[src] = { state: 0, waiters: [] };
      var s = document.createElement("script");
      s.src = src;
      s.async = true;
      s.onload = function () {
        entry.state = window[globalName] ? 1 : 2;
        var list = entry.waiters.slice();
        entry.waiters.length = 0;
        for (var i = 0; i < list.length; i++) {
          try { list[i](entry.state === 1 ? null : new Error("failed to load " + src)); } catch (e) {}
        }
      };
      s.onerror = function () {
        entry.state = 2;
        var list = entry.waiters.slice();
        entry.waiters.length = 0;
        for (var i = 0; i < list.length; i++) {
          try { list[i](new Error("failed to load " + src)); } catch (e) {}
        }
      };
      (document.head || document.documentElement).appendChild(s);
    }
    if (entry.state === 1) cb(null);
    else if (entry.state === 2) cb(new Error("failed to load " + src));
    else entry.waiters.push(cb);
  }

  /* Data URL -> ArrayBuffer, cached per model so re-entering a slide does
     not pay the Base64 decode cost twice. */
  var decodedBuffers = {};
  function decodeDataUrl(key, dataUrl) {
    if (decodedBuffers[key]) return decodedBuffers[key];
    var comma = dataUrl.indexOf(",");
    var base64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
    var binary = window.atob(base64);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    decodedBuffers[key] = bytes.buffer;
    return bytes.buffer;
  }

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
    if (vis) {
      this._start();
    } else if (!this.slideActive) {
      /* Do not kill the render loop of the currently active slide. On
         iOS/Safari the IntersectionObserver callback can race with a slide
         transition and briefly report "not intersecting", which would freeze
         the active 3D scene (e.g. the F1 bolid) until the next gesture. */
      this._stop();
    }
  };

  /* Called by syncActiveStages(): an inactive slide ALWAYS stops its loop */
  Stage.prototype.setSlideActive = function (flag) {
    flag = !!flag;
    if (flag === this.slideActive) return;
    this.slideActive = flag;
    if (flag) {
      if (this.visible) this._start();
    } else {
      this._stop();
    }
  };

  /* Force a stage on the currently active slide to re-measure and start its
     render loop immediately. The Stitch scene calls this every time its
     screen becomes active, so the loop never waits for a delayed
     IntersectionObserver callback from the lazy-loading path. */
  Stage.prototype.ensureRunning = function () {
    if (!this.ok || this.disposed || !this.slideActive) return;
    this._resize();
    this.visible = true;
    this._start();
  };

  Stage.prototype._start = function () {
    if (!this.ok || this.disposed || !this.visible || !this.slideActive || this._looping) return;
    if (typeof document !== "undefined" && document.hidden) return;
    this._looping = true;
    this._clock.getDelta();             /* discard the idle gap */
    var self = this;
    this.renderer.setAnimationLoop(function () {
      if (self.disposed || !self.visible || !self.slideActive || document.hidden) {
        self._stop();
        return;
      }
      var dt = Math.min(self._clock.getDelta(), 0.05);
      self.time += dt;
      self.smooth.lerp(self.pointer, 0.06);
      for (var i = 0; i < self.frames.length; i++) self.frames[i](self.time, dt, self);
      self.renderer.render(self.scene, self.camera);
      if (!self._readyFired) {
        self._readyFired = true;
        for (var k = 0; k < self.readyHooks.length; k++) self.readyHooks[k](self);
        markFirstReady();
      }
    });
  };

  Stage.prototype._stop = function () {
    this._looping = false;
    if (this.renderer) this.renderer.setAnimationLoop(null);
  };

  Stage.prototype.onFrame = function (fn) { this.frames.push(fn); return this; };
  Stage.prototype.onResize = function (fn) { this.resizeHooks.push(fn); return this; };
  Stage.prototype.onDispose = function (fn) { this.disposeHooks.push(fn); return this; };
  /* Fires once, right after the very first frame has been rendered */
  Stage.prototype.onReady = function (fn) {
    if (this._readyFired) fn(this);
    else this.readyHooks.push(fn);
    return this;
  };
  Stage.prototype.add = function (obj) { this.scene.add(obj); return obj; };

  Stage.prototype._resize = function () {
    if (!this.ok || this.disposed) return;
    var w = this.container.clientWidth;
    var h = this.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setPixelRatio(isMobile ? 1 : Math.min(window.devicePixelRatio || 1, 1.5));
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
    var hooks = this.disposeHooks.slice();
    this.disposeHooks.length = 0;
    for (var h = 0; h < hooks.length; h++) {
      try { hooks[h](this); } catch (e) { if (window.console && console.error) console.error(e); }
    }
    if (this.scene) disposeTree(this.scene);
    if (this.envTexture) {
      /* per-stage wrapper around the shared CPU buffer (dispose frees only
         this context's GPU copy; the cached buffer stays reusable) */
      this.envTexture.dispose();
      this.envTexture = null;
    }
    if (this.renderer) {
      try { this.renderer.renderLists.dispose(); } catch (e) {}
      this.renderer.dispose();
      if (this.renderer.forceContextLoss) {
        try { this.renderer.forceContextLoss(); } catch (e) {}
      }
      this.renderer = null;
    }
    if (this.container && this.container.__stage === this) this.container.__stage = null;
    /* detach the lost canvas so the next boot starts from a clean one */
    if (this.canvas && this.canvas.parentNode) this.canvas.parentNode.removeChild(this.canvas);
    this.canvas = null;
    this.scene = null;
    this.camera = null;
    this.frames.length = 0;
    this.resizeHooks.length = 0;
    this.readyHooks.length = 0;
    var i = allStages.indexOf(this);
    if (i > -1) allStages.splice(i, 1);
  };

  var TEXTURE_SLOTS = [
    "map", "normalMap", "roughnessMap", "metalnessMap", "emissiveMap",
    "aoMap", "alphaMap", "bumpMap", "displacementMap", "lightMap",
    "specularMap", "clearcoatMap", "clearcoatNormalMap", "clearcoatRoughnessMap",
    "sheenColorMap", "sheenRoughnessMap", "transmissionMap", "thicknessMap"
  ];
  function disposeTextures(m, seen) {
    for (var s = 0; s < TEXTURE_SLOTS.length; s++) {
      var tex = m[TEXTURE_SLOTS[s]];
      if (tex && !tex.__shared && seen.indexOf(tex) < 0) {
        seen.push(tex);
        try { tex.dispose(); } catch (e) {}
      }
    }
  }
  /* Frees every non-shared GPU resource of a scene graph. Shared cached
     geometries / materials / procedural textures (marked __shared) stay
     reusable by the next boot. */
  function disposeTree(root) {
    if (!root) return;
    var seenGeo = [];
    var seenMat = [];
    var seenTex = [];
    root.traverse(function (obj) {
      if (obj.geometry && !obj.geometry.__shared && seenGeo.indexOf(obj.geometry) < 0) {
        seenGeo.push(obj.geometry);
        try { obj.geometry.dispose(); } catch (e) {}
      }
      if (obj.material) {
        var mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (var i = 0; i < mats.length; i++) {
          var m = mats[i];
          if (!m || m.__shared || seenMat.indexOf(m) >= 0) continue;
          seenMat.push(m);
          disposeTextures(m, seenTex);
          try { m.dispose(); } catch (e) {}
        }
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

  /* fast crystal / glass pink — single opaque-style pass, no transmission.
     makeGlossyMaterial() picks MeshPhysicalMaterial on desktop and the
     lighter MeshStandardMaterial on phones (clearcoat dropped, env boosted) */
  MAT.glass = function () {
    return MAT._glass || (MAT._glass = markShared(makeGlossyMaterial({
      color: 0xff99aa,
      transparent: true, opacity: 0.72,
      roughness: 0.08, metalness: 0.1,
      clearcoat: 1.0, clearcoatRoughness: 0.05,
      emissive: 0x3a0016, emissiveIntensity: 0.6,
      envMapIntensity: 1.4, side: T.FrontSide
    })));
  };

  MAT.gold = function () {
    return MAT._gold || (MAT._gold = markShared(makeGlossyMaterial({
      color: 0xf3d7a0, roughness: 0.22, metalness: 0.95,
      envMapIntensity: 1.6, side: T.DoubleSide
    })));
  };

  /* glossy ruby seal */
  MAT.ruby = function () {
    return MAT._ruby || (MAT._ruby = markShared(makeGlossyMaterial({
      color: 0xd90429, roughness: 0.22, metalness: 0.05,
      clearcoat: 0.9, clearcoatRoughness: 0.06,
      emissive: 0x3a0008, emissiveIntensity: 0.3,
      envMapIntensity: 1.2, side: T.DoubleSide
    })));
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
    markShared(t);
    return t;
  }

  /* matte pink paper / plastic (envelope body) with soft gradient */
  MAT.paper = function () {
    if (!MAT._paper) {
      MAT._paper = markShared(makeGlossyMaterial({
        color: 0xffffff, roughness: 0.62, metalness: 0.0,
        clearcoat: 0.18, clearcoatRoughness: 0.6,
        sheen: 0.4, sheenColor: new T.Color(0xffd0de),
        envMapIntensity: 0.9, side: T.DoubleSide
      }));
      MAT._paper.map = paperTexture();
      MAT._paper.needsUpdate = true;
    }
    return MAT._paper;
  };

  /* lighter flap paper tone */
  MAT.flap = function () {
    return MAT._flap || (MAT._flap = markShared(makeGlossyMaterial({
      color: 0xf48fb1, roughness: 0.58, metalness: 0.0,
      clearcoat: 0.2, clearcoatRoughness: 0.55,
      envMapIntensity: 1.0, side: T.DoubleSide
    })));
  };

  /* pearl trim (flap edge) */
  MAT.pearl = function () {
    return MAT._pearl || (MAT._pearl = markShared(makeGlossyMaterial({
      color: 0xfdf6ff, roughness: 0.25, metalness: 0.35,
      clearcoat: 1.0, clearcoatRoughness: 0.1,
      emissive: 0x3a2a44, emissiveIntensity: 0.12,
      envMapIntensity: 1.5, side: T.DoubleSide
    })));
  };

  /* white letter paper */
  MAT.letter = function () {
    return MAT._letter || (MAT._letter = markShared(makeGlossyMaterial({
      color: 0xfff3f6, roughness: 0.7, metalness: 0.0,
      envMapIntensity: 0.8, side: T.DoubleSide
    })));
  };

  /* pink gem glass (pendants, small hearts) */
  MAT.gem = function () {
    return MAT._gem || (MAT._gem = markShared(makeGlossyMaterial({
      color: 0xffc9dd, roughness: 0.05, metalness: 0.0,
      clearcoat: 1.0, clearcoatRoughness: 0.05,
      emissive: 0x4a0020, emissiveIntensity: 0.25,
      transparent: true, opacity: 0.88, envMapIntensity: 2.0, side: T.DoubleSide
    })));
  };

  /* soft additive core glow */
  MAT.coreGlow = function () {
    return MAT._core || (MAT._core = markShared(new T.MeshBasicMaterial({
      color: 0xff4d8d, transparent: true, opacity: 0.2,
      blending: T.AdditiveBlending, depthWrite: false, side: T.BackSide
    })));
  };

  /* glossy candy heart (game / swarm — cheap, no transmission) */
  var CANDY = ["#ff5f8f", "#ff2d6f", "#e01e5a", "#ff477e", "#c9184a"];
  MAT.candy = function (i) {
    var k = "candy" + (i || 0);
    return MAT[k] || (MAT[k] = markShared(makeGlossyMaterial({
      color: new T.Color(CANDY[(i || 0) % CANDY.length]),
      roughness: 0.26, metalness: 0.0,
      clearcoat: 0.7, clearcoatRoughness: 0.16,
      emissive: 0x5a0018, emissiveIntensity: 0.42,
      envMapIntensity: 1.0, side: T.FrontSide
    })));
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

  /* big plump heart: deep bevel, lightweight tessellation (24 / 8) */
  function heartGeometry(opts) {
    opts = opts || {};
    var depth = opts.depth || 0.62;
    var bevelSize = opts.bevelSize || 0.35;
    var bevelThickness = opts.bevelThickness || 0.45;
    var bevelSegments = opts.bevelSegments || 8;
    var curveSegments = opts.curveSegments || 24;
    var steps = opts.steps || 1;
    var key = "hg|" + [depth, bevelSize, bevelThickness, bevelSegments, curveSegments, steps, opts.scale || 1].join("_");
    if (geoCache[key]) return geoCache[key];
    var geo = new T.ExtrudeGeometry(heartShape(opts.scale || 1), {
      depth: depth,
      bevelEnabled: true,
      bevelSegments: bevelSegments,
      steps: steps,
      bevelSize: bevelSize,
      bevelThickness: bevelThickness,
      curveSegments: curveSegments
    });
    geo.center();
    geo.computeVertexNormals();
    geoCache[key] = markShared(geo);
    return geo;
  }

  /* One symmetric half of the heart outline (flat cut along x = 0).
     In shape space the left half spans exactly x = -2 … 0 and the right
     half x = 0 … +2, so the two THREE.Shape halves are exact mirrors and
     never overlap: both control points of every bezier curve are mirrored
     by `s` (left: s = -1, right: s = +1). */
  var HEART_HALF_SPAN = 2 / 1.12; /* maps the classic outline (max |x| = 1.12) to x = ±2 */
  function heartHalfShape(side) {
    var s = side < 0 ? -1 : 1;
    var u = HEART_HALF_SPAN;
    var shape = new T.Shape();
    shape.moveTo(0, 0.72 * u);
    shape.bezierCurveTo(0.58 * s * u, 1.14 * u, 1.12 * s * u, 0.9 * u, 1.12 * s * u, 0.34 * u);
    shape.bezierCurveTo(1.12 * s * u, -0.36 * u, 0.18 * s * u, -0.9 * u, 0, -1.06 * u);
    shape.closePath();
    return shape;
  }

  /* left (side < 0) / right (side > 0) extruded heart halves, aligned to
     the same centred origin as heartGeometry() so they mate at the middle.
     The halves are extruded in the ±2 shape space, clamped back to their
     own side of x = 0 and finally normalised to the visual heart units. */
  function heartHalfGeometry(side, opts) {
    opts = opts || {};
    var sideKey = side < 0 ? "l" : "r";
    var depth = opts.depth || 0.62;
    var bevelSize = opts.bevelSize || 0.2;
    var bevelThickness = opts.bevelThickness || 0.25;
    var bevelSegments = opts.bevelSegments || 8;
    var curveSegments = opts.curveSegments || 24;
    var steps = opts.steps || 1;
    var key = "hh|" + sideKey + "|" + [depth, bevelSize, bevelThickness, bevelSegments, curveSegments, steps].join("_");
    if (geoCache[key]) return geoCache[key];
    var sgn = side < 0 ? -1 : 1;
    var u = HEART_HALF_SPAN;
    var geo = new T.ExtrudeGeometry(heartHalfShape(sgn), {
      depth: depth * u,
      bevelEnabled: true,
      bevelSegments: bevelSegments,
      steps: steps,
      bevelSize: bevelSize * u,
      bevelThickness: bevelThickness * u,
      curveSegments: curveSegments
    });
    /* The outline bevel expands the contour outward, which would make each
       half overhang the x = 0 cut line and overlap its twin in the centre.
       Clamp every vertex back to its own side (left: -2 … 0, right: 0 … +2)
       so the flat cut faces meet exactly at x = 0 with zero double-blending. */
    var pos = geo.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      if (sgn > 0 ? x < 0 : x > 0) pos.setX(i, 0);
    }
    pos.needsUpdate = true;
    /* y/z centres are shared by both halves (x cut is exactly on the axis) */
    geo.computeBoundingBox();
    var bb = geo.boundingBox;
    geo.translate(0, -(bb.min.y + bb.max.y) / 2, -(bb.min.z + bb.max.z) / 2);
    /* back from the ±2 shape space to the visual heart units */
    geo.scale(1 / u, 1 / u, 1 / u);
    geo.computeVertexNormals();
    geoCache[key] = markShared(geo);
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
    geoCache._small = markShared(geo);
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
     Crystal heart (fast translucent glass, optional inner glow)
     ================================================================ */
  function buildCrystalHeart(opts) {
    opts = opts || {};
    var group = new T.Group();
    var geo = heartGeometry({ bevelSize: 0.2, bevelThickness: 0.25, bevelSegments: 8, curveSegments: 24 });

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

    var scale = opts.scale || 1;
    group.scale.setScalar(scale);
    return { group: group, heart: heart, core: core, innerLight: innerLight };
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
    /* centred on the closed envelope so the glossy ruby heart reads clearly */
    seal.position.set(0, -H * 0.5, 0.072);
    seal.scale.setScalar(opts.seal || 1);
    flapPivot.add(seal);

    /* the letter lives inside the slab; it rises out ONLY when the flap opens.
       While the envelope is closed the slip is fully hidden (visible = false)
       and is also smaller + deeper inside, so no white paper can ever peek
       through or stick out of a closed envelope. */
    var letter = null;
    if (opts.letter) {
      var lw = W * 0.8, lh = H * 0.68;
      var letterGeo = new T.ExtrudeGeometry(roundedRectShape(lw, lh, 0.05), {
        depth: 0.025, bevelEnabled: false, curveSegments: 8
      });
      letterGeo.translate(0, 0, -0.0125);
      letter = new T.Mesh(letterGeo, MAT.letter());
      letter.position.set(0, H * 0.02, frontZ - 0.075);
      letter.visible = false;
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
          var letterShown = st.target > 0 || o > 0.03;
          letter.visible = letterShown;
          if (letterShown) {
            letter.position.y = H * 0.02 + H * 0.55 * o;
            letter.position.z = frontZ - 0.075 + 0.02 * o;
            letter.rotation.x = -o * 0.05;
          }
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
    markShared(_sparkTex);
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
     Real volumetric 3D "18" (not a flat image, no skew / no tilt).
     "1" = extruded glyph; "8" = two extruded bevelled loops with a
     rounded waist bridge; golden-pearl MeshPhysicalMaterial.
     The material is exposed via group.userData.material so scenes can
     drive its emissive flash without touching the shared geometry.
     ================================================================ */
  function buildNumber18(opts) {
    opts = opts || {};
    var size = opts.size || 2.0;
    var k = size / 2.0;

    var mat = opts.material || makeGlossyMaterial({
      color: 0xffb414, metalness: 0.62, roughness: 0.22,
      emissive: 0xff7a00, emissiveIntensity: 0.62,
      clearcoat: 1.0, clearcoatRoughness: 0.06, envMapIntensity: 1.35, side: T.DoubleSide
    });

    var number18Group = new T.Group();

    /* ---- digit "1": one clean extruded glyph with base and flag ---- */
    var oneGeo = extrudeCentered(digitOneShape(), 0.26, 0.028, 0.032, 24);
    var one = new T.Mesh(oneGeo, mat);
    one.position.x = -0.52 * k;
    one.scale.setScalar(k);
    number18Group.add(one);

    /* ---- digit "8": two bevelled, flat loops (real enclosed counters) ---- */
    var topGeo = extrudeCentered(ringShape(0, 0, 0.30, 0.33, 0.16, 0.19), 0.26, 0.028, 0.032, 24);
    var botGeo = extrudeCentered(ringShape(0, 0, 0.32, 0.35, 0.17, 0.20), 0.26, 0.028, 0.032, 24);
    var topLoop = new T.Mesh(topGeo, mat);
    topLoop.position.set(0.44 * k, 0.30 * k, 0);
    topLoop.scale.setScalar(k);
    var botLoop = new T.Mesh(botGeo, mat);
    botLoop.position.set(0.44 * k, -0.30 * k, 0);
    botLoop.scale.setScalar(k);
    number18Group.add(topLoop, botLoop);

    /* a rounded waist bridge makes the two loops read as a single "8" */
    var bridge = new T.Mesh(new T.SphereGeometry(0.19 * k, 20, 14), mat);
    bridge.scale.set(1.0, 0.62, 0.72);
    bridge.position.set(0.44 * k, 0, 0);
    number18Group.add(bridge);

    /* centre + no tilt/skew; sits inside the heart at z=0, moves with it */
    number18Group.position.z = opts.z != null ? opts.z : 0;
    number18Group.name = "number18";
    number18Group.userData.material = mat;
    return number18Group;
  }

  /* ================================================================
     Export
     ================================================================ */
  window.Lib3D = {
    reduced: reduced,
    isMobile: isMobile,
    isMobileNow: detectMobile,
    Stage: Stage,
    whenVisible: whenVisible,
    defineScene: defineScene,
    syncActiveStages: syncActiveStages,
    onSync: onSync,
    loadDataScript: loadDataScript,
    decodeDataUrl: decodeDataUrl,
    onFirstReady: onFirstReady,
    markFirstReady: markFirstReady,
    MAT: MAT,
    heartShape: heartShape,
    heartGeometry: heartGeometry,
    heartHalfGeometry: heartHalfGeometry,
    smallHeartGeometry: smallHeartGeometry,
    roundedRectShape: roundedRectShape,
    buildNumber18: buildNumber18,
    buildCrystalHeart: buildCrystalHeart,
    buildEnvelope: buildEnvelope,
    buildNeonHeart: buildNeonHeart,
    buildSparks: buildSparks,
    ParticleBurst: ParticleBurst,
    sparkTexture: sparkTexture,
    envIsShared: function () { return !!sharedEnv.ready; },
    disposeAll: function () { allStages.slice().forEach(function (s) { s.dispose(); }); }
  };

  window.addEventListener("pagehide", function () {
    window.Lib3D.disposeAll();
  }, { once: true });
})();
