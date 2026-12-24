/* Live animated background — procedural canvas particles (no images).
   Exact standalone component. Calls requestAnimationFrame. Never blocks.
   Performance notes (budget smartphones):
   - 18 particles on phones / narrow viewports, 45 on wide desktops;
   - no canvas shadow blur / shadow colour (very slow on mobile 2D canvas):
     crisp glyphs drawn with globalAlpha only;
   - the RAF loop is fully cancelled while the tab is hidden and resumed
     when it becomes visible again. */
(function () {
  "use strict";

  var canvas = document.getElementById('magic-bg-canvas');
  if (!canvas) return;
  var ctx = canvas.getContext('2d');
  if (!ctx) return;

  var ua = (navigator && navigator.userAgent) || '';
  var isMobile = /Android|iPhone|iPad|iPod/i.test(ua) || (window.innerWidth || 0) < 768;
  var reduceMotion = false;
  try {
    reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  } catch (e) {}

  var w = canvas.width = window.innerWidth;
  var h = canvas.height = window.innerHeight;
  var resizeTimer = 0;
  window.addEventListener('resize', function () {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      resizeTimer = 0;
      w = canvas.width = window.innerWidth;
      h = canvas.height = window.innerHeight;
    }, 120);
  }, { passive: true });

  var symbols = ['♡', '♥', '✦', '✿', '✨'];
  var colors = ['#ff6b9d', '#ffb3c6', '#ffd166', '#ff4d88', '#ffffff'];
  var PARTICLE_COUNT = isMobile ? 18 : (reduceMotion ? 22 : 45);

  var particles = Array.from({ length: PARTICLE_COUNT }, function () {
    return {
      x: Math.random() * w,
      y: Math.random() * h,
      size: 12 + Math.random() * 16,
      speedY: 0.4 + Math.random() * 0.9,
      swayOffset: Math.random() * Math.PI * 2,
      swaySpeed: 0.015 + Math.random() * 0.02,
      angle: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 0.02,
      alpha: Math.random(),
      alphaDir: Math.random() > 0.5 ? 0.008 : -0.008,
      symbol: symbols[Math.floor(Math.random() * symbols.length)],
      color: colors[Math.floor(Math.random() * colors.length)]
    };
  });

  var rafId = 0;
  var running = false;

  function draw() {
    ctx.clearRect(0, 0, w, h);
    for (var k = 0; k < particles.length; k++) {
      var p = particles[k];
      p.y -= p.speedY;
      p.swayOffset += p.swaySpeed;
      p.x += Math.sin(p.swayOffset) * 0.6;
      p.angle += p.rotSpeed;
      p.alpha += p.alphaDir;

      if (p.alpha >= 0.85) { p.alpha = 0.85; p.alphaDir = -Math.abs(p.alphaDir); }
      if (p.alpha <= 0) {
        p.alpha = 0;
        p.alphaDir = Math.abs(p.alphaDir);
        p.x = Math.random() * w;
        p.y = h + 20;
      }
      if (p.y < -30) { p.y = h + 20; p.x = Math.random() * w; }

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.globalAlpha = p.alpha;
      ctx.font = p.size + 'px sans-serif';
      ctx.fillStyle = p.color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(p.symbol, 0, 0);
      ctx.restore();
    }
  }

  function animateBg() {
    rafId = 0;
    if (!running) return;
    draw();
    if (running) rafId = window.requestAnimationFrame(animateBg);
  }

  function start() {
    if (running || document.hidden) return;
    running = true;
    if (!rafId) rafId = window.requestAnimationFrame(animateBg);
  }

  function stop() {
    running = false;
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) stop();
    else start();
  });
  window.addEventListener('pagehide', stop);
  window.addEventListener('beforeunload', stop);

  /* first paint immediately, then hand over to the RAF loop */
  draw();
  start();

  /* expose a tiny read-only hook for diagnostics / tests */
  window.__bgParticles = {
    count: particles.length,
    isMobile: isMobile,
    isRunning: function () { return running; },
    hasShadows: false
  };
})();
