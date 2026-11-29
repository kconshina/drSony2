/* Live animated background — procedural canvas particles (no images).
   Exact standalone component. Calls requestAnimationFrame. Never blocks. */
(function () {
  "use strict";

  var canvas = document.getElementById('magic-bg-canvas');
  if (!canvas) return;
  var ctx = canvas.getContext('2d');
  if (!ctx) return;

  var w = canvas.width = window.innerWidth;
  var h = canvas.height = window.innerHeight;
  window.addEventListener('resize', function () {
    w = canvas.width = window.innerWidth;
    h = canvas.height = window.innerHeight;
  });

  var symbols = ['♡', '♥', '✦', '✿', '✨'];
  var colors = ['#ff6b9d', '#ffb3c6', '#ffd166', '#ff4d88', '#ffffff'];

  var particles = Array.from({ length: 45 }, function () {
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

  function animateBg() {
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
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 10;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(p.symbol, 0, 0);
      ctx.restore();
    }
    requestAnimationFrame(animateBg);
  }
  animateBg();
})();
