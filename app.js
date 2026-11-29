/* webapp-visual · standalone 12-state deck. Every button is wired. */
(function () {
  "use strict";

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var reduceMotion = false;
  try { reduceMotion = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) {}

  function ready(fn) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fn);
    else fn();
  }
  function rand(min, max) { return min + Math.random() * (max - min); }
  function haptic(ms) { try { if (navigator.vibrate) navigator.vibrate(ms || 12); } catch (e) {} }

  /* ----- letters for the 5 envelopes ----- */
  var LETTERS = [
    { title: "Открыть, когда тебе грустно", body: "Помни, что я всегда рядом. Ты сильная, красивая и самая любимая. <span class=\"pink\">♡</span> Я верю в тебя!" },
    { title: "Открыть, когда скучаешь по мне", body: "Я думаю о тебе всё время. Куда бы ты ни была — ты у меня в сердце. <span class=\"pink\">♡</span>" },
    { title: "Открыть, когда хочешь улыбнуться", body: "Твоя улыбка — самое лучшее на свете. Смотрю на тебя и сразу становится светлее. <span class=\"pink\">♡</span>" },
    { title: "Открыть, когда хочешь вспомнить, как сильно я тебя люблю", body: "Моя любовь к тебе каждый день становится больше. Ты мой самый любимый человек. <span class=\"pink\">♡</span>" },
    { title: "Открыть просто так", body: "С днём рождения, моя любимая! Спасибо тебе за то, что ты есть. Ты — моё счастье. <span class=\"pink\">♡</span>" }
  ];

  ready(function () {
    try { if (window.Telegram && window.Telegram.WebApp) { window.Telegram.WebApp.ready(); window.Telegram.WebApp.expand(); } } catch (e) {}

    var screens = $$(".screen");
    var modal = $("#letter-modal");
    var gameField = $("#game-field");
    var gameScore = $("#game-score");
    var gamePause = $("#game-pause");
    var gameExit = $("#game-exit");
    var gallery = $(".gallery");
    var fullBtn = $(".square-btn.full");
    var letterTitle = $("#letter-title");
    var letterBody = $("#letter-body");
    var game = { score: 0, running: false, paused: false, timer: null };

    /* ================= ATMOSPHERE ================= */
    var dust = $("#dust");
    if (dust) {
      for (var i = 0; i < 30; i++) {
        var d = document.createElement("i");
        d.style.left = rand(2, 98).toFixed(1) + "%";
        d.style.top = rand(2, 98).toFixed(1) + "%";
        d.style.animationDelay = (-rand(0, 9)).toFixed(2) + "s";
        d.style.animationDuration = rand(6, 13).toFixed(2) + "s";
        if (Math.random() < 0.4) { d.style.width = "2px"; d.style.height = "2px"; }
        dust.appendChild(d);
      }
    }
    var hearts = $("#hearts");
    var heartGlyphs = ["♡", "♥", "✦", "✿"];
    if (hearts) {
      for (var j = 0; j < 20; j++) {
        var h = document.createElement("i");
        h.textContent = heartGlyphs[j % heartGlyphs.length];
        h.style.left = rand(2, 97).toFixed(1) + "%";
        h.style.top = rand(4, 94).toFixed(1) + "%";
        h.style.fontSize = rand(10, 26).toFixed(0) + "px";
        h.style.setProperty("--o", rand(0.25, 0.8).toFixed(2));
        h.style.animationDelay = (-rand(0, 10)).toFixed(2) + "s";
        h.style.animationDuration = rand(7, 14).toFixed(2) + "s";
        hearts.appendChild(h);
      }
    }
    var petals = $("#petals");
    if (petals) {
      for (var k = 0; k < 16; k++) {
        var p = document.createElement("i");
        p.style.left = rand(-4, 102).toFixed(1) + "%";
        p.style.width = rand(7, 13).toFixed(0) + "px";
        p.style.height = rand(10, 17).toFixed(0) + "px";
        p.style.animationDelay = (-rand(0, 16)).toFixed(2) + "s";
        p.style.animationDuration = rand(11, 21).toFixed(2) + "s";
        petals.appendChild(p);
      }
    }
    var finalStars = $("#final-stars");
    if (finalStars) {
      for (var m = 0; m < 60; m++) {
        var s = document.createElement("span");
        s.className = "fh" + (Math.random() < 0.32 ? " gold" : "");
        s.textContent = Math.random() < 0.32 ? "✦" : "♥";
        s.style.left = rand(2, 98).toFixed(1) + "%";
        s.style.top = rand(2, 96).toFixed(1) + "%";
        s.style.fontSize = rand(7, 20).toFixed(0) + "px";
        s.style.animationDelay = (-rand(0, 4)).toFixed(2) + "s";
        s.style.animationDuration = rand(3, 7).toFixed(2) + "s";
        s.style.opacity = rand(0.25, 0.9).toFixed(2);
        finalStars.appendChild(s);
      }
    }

    /* ================= NAVIGATION (paged fullscreen slides) ================= */
    var current = 0;
    var dotsContainer = $("#page-dots");
    if (dotsContainer) {
      screens.forEach(function (_, idx) {
        var b = document.createElement("button");
        b.type = "button"; b.className = "pg-dot"; b.setAttribute("aria-label", "Экран " + (idx + 1));
        dotsContainer.appendChild(b);
      });
    }
    var pageDots = $$("#page-dots .pg-dot");
    var prevBtn = $("#page-prev");
    var nextBtn = $("#page-next");

    function updateNav() {
      pageDots.forEach(function (d, idx) { d.classList.toggle("on", idx === current); d.setAttribute("aria-current", idx === current ? "true" : "false"); });
      if (prevBtn) prevBtn.disabled = current <= 0;
      if (nextBtn) nextBtn.disabled = current >= screens.length - 1;
    }

    function scrollToScreen(index) { goTo(index); }
    function goTo(index) {
      if (!screens.length) return;
      index = Math.max(0, Math.min(screens.length - 1, index));
      var dir = index >= current ? 1 : -1;
      current = index;
      screens.forEach(function (s, i) {
        s.classList.remove("is-leaving");
        s.classList.toggle("is-active", i === index);
      });
      updateNav();
      /* nudge Three.js stages to re-measure the now-visible canvas */
      try { window.dispatchEvent(new Event("resize")); } catch (e) {}
      setTimeout(function () { try { window.dispatchEvent(new Event("resize")); } catch (e) {} }, 80);
      /* hide win overlay when (re)entering the game */
      var gw = $("#game-win");
      if (gw) gw.classList.remove("show");
      if (screens[index].classList.contains("game-screen")) startGame();
      else if (game.running) stopGame();
      (void dir);
    }

    function screenIndexOf(el) { var s = el.closest ? el.closest(".screen") : null; return s ? screens.indexOf(s) : current; }
    function nextFrom(el) { scrollToScreen(screenIndexOf(el) + 1); }
    function prevFrom(el) { scrollToScreen(screenIndexOf(el) - 1); }

    $$(".scroll-down").forEach(function (el) {
      el.addEventListener("click", function () { haptic(8); nextFrom(el); });
      el.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); nextFrom(el); } });
    });
    $$(".next-step").forEach(function (el) { el.addEventListener("click", function () { haptic(); nextFrom(el); }); });
    var openBtn = $("#open-surprise");
    if (openBtn) openBtn.addEventListener("click", function () { haptic(); scrollToScreen(1); });

    if (prevBtn) prevBtn.addEventListener("click", function () { haptic(8); scrollToScreen(current - 1); });
    if (nextBtn) nextBtn.addEventListener("click", function () { haptic(8); scrollToScreen(current + 1); });
    pageDots.forEach(function (d, idx) { d.addEventListener("click", function () { scrollToScreen(idx); }); });

    /* keyboard paging */
    document.addEventListener("keydown", function (e) {
      if (modal && modal.classList.contains("open")) return;
      var tag = (e.target && e.target.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || (e.target && e.target.isContentEditable)) return;
      if (e.key === "ArrowRight" || e.key === "PageDown") { e.preventDefault(); scrollToScreen(current + 1); }
      else if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); scrollToScreen(current - 1); }
    });

    scrollToScreen(0);

    /* ================= GALLERY ================= */
    var photo = $("#gallery-photo");
    var caption = $("#gallery-caption");
    var dots = $$("#gallery-dots .dot");
    var galleryData = [
      { cls: "p1", cap: 'Ты и я <span class="pink">♡</span>' },
      { cls: "p2", cap: 'Мой тёплый закат <span class="pink">♡</span>' },
      { cls: "p3", cap: 'Наши глаза <span class="pink">♡</span>' },
      { cls: "p4", cap: 'Бесконечно твоя <span class="pink">♡</span>' }
    ];
    var photoIndex = 0;
    function setPhoto(i) {
      if (!photo) return;
      photoIndex = (i + galleryData.length) % galleryData.length;
      photo.className = "gallery-img " + galleryData[photoIndex].cls;
      if (caption) caption.innerHTML = galleryData[photoIndex].cap;
      dots.forEach(function (d, idx) { d.classList.toggle("on", idx === photoIndex); });
      void photo.offsetWidth; photo.classList.add("photo-in");
      if (window.Blocks3D && window.Blocks3D.galleryShow) window.Blocks3D.galleryShow(photoIndex);
      haptic(8);
    }
    $$(".nav-l").forEach(function (b) { b.addEventListener("click", function () { setPhoto(photoIndex - 1); }); });
    $$(".nav-r").forEach(function (b) { b.addEventListener("click", function () { setPhoto(photoIndex + 1); }); });
    dots.forEach(function (d, idx) { d.addEventListener("click", function () { setPhoto(idx); }); });

    /* swipe gallery */
    var touchX = 0, touchY = 0;
    if (photo) {
      photo.addEventListener("touchstart", function (e) { touchX = e.changedTouches[0].clientX; touchY = e.changedTouches[0].clientY; }, { passive: true });
      photo.addEventListener("touchend", function (e) {
        var dx = e.changedTouches[0].clientX - touchX, dy = e.changedTouches[0].clientY - touchY;
        if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) { setPhoto(photoIndex + (dx < 0 ? 1 : -1)); return; }
        if (gallery && gallery.classList.contains("is-full")) closeFullscreen();
      }, { passive: true });
      photo.addEventListener("click", function () { if (gallery && gallery.classList.contains("is-full")) closeFullscreen(); });
    }

    function closeFullscreen() {
      if (!gallery) return;
      gallery.classList.remove("is-full");
      document.body.classList.remove("gallery-open");
      if (fullBtn) { fullBtn.setAttribute("aria-pressed", "false"); fullBtn.textContent = "⤢"; }
    }
    if (fullBtn && gallery) {
      fullBtn.addEventListener("click", function () {
        var on = gallery.classList.toggle("is-full");
        document.body.classList.toggle("gallery-open", on);
        fullBtn.setAttribute("aria-pressed", String(on));
        fullBtn.textContent = on ? "⤡" : "⤢";
      });
    }

    /* ================= CLICKER ================= */
    var clickerHeart = $(".clicker .neon-heart");
    if (clickerHeart) {
      clickerHeart.addEventListener("click", function () {
        haptic(14);
        /* smooth 3D pulse + rising swarm of small hearts */
        if (window.Blocks3D && window.Blocks3D.clickerBurst) window.Blocks3D.clickerBurst();
        /* reveal + re-pulse the reaction label */
        var answer = $(".clicker .answer");
        if (answer) {
          answer.classList.remove("is-shown", "answer-pop");
          void answer.offsetWidth;
          answer.classList.add("is-shown", "answer-pop");
        }
      });
    }

    /* ================= EDITABLE BIRTHDAY DATE ================= */
    $$("[data-bday]").forEach(function (cell) {
      try { var saved = localStorage.getItem("bday-date"); if (saved) cell.textContent = saved; } catch (e) {}
      cell.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); cell.blur(); } });
      cell.addEventListener("blur", function () {
        var v = cell.textContent.replace(/\u00a0/g, " ").trim();
        try { localStorage.setItem("bday-date", v); } catch (e) {}
      });
    });

    /* ================= COMPLIMENTS CARDS ================= */
    $$(".card-flip").forEach(function (c) { c.addEventListener("click", function () { c.classList.toggle("flipped"); haptic(8); }); });

    /* ================= LETTER MODAL ================= */
    /* expose letter opening for the 3D envelope scene */
    window.SurpriseApp = { openLetter: openLetter, closeLetter: closeLetter };

    function openLetter(idx) {
      if (!modal) return;
      idx = ((idx % LETTERS.length) + LETTERS.length) % LETTERS.length;
      var L = LETTERS[idx];
      if (letterTitle) letterTitle.innerHTML = L.title + ' <span class="pink">♡</span>';
      if (letterBody) letterBody.innerHTML = L.body;
      modal.classList.add("open"); modal.setAttribute("aria-hidden", "false"); document.body.classList.add("modal-open");
    }
    function closeLetter() {
      if (!modal) return;
      modal.classList.remove("open"); modal.setAttribute("aria-hidden", "true"); document.body.classList.remove("modal-open");
      /* reset the 3D envelope back to its grid slot; no page change */
      if (window.Blocks3D && window.Blocks3D.envReset) window.Blocks3D.envReset();
    }
    var envStage = $("#env-stage");
    $$(".env-hit").forEach(function (env) {
      env.addEventListener("click", function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        if (e && e.preventDefault) e.preventDefault();
        var idx = parseInt(env.getAttribute("data-letter") || "0", 10); if (isNaN(idx)) idx = 0;
        haptic();
        /* two-stage: 1st click zoom, 2nd click open */
        if (window.Blocks3D && window.Blocks3D.envActivate) window.Blocks3D.envActivate(idx);
      });
    });
    $$("[data-close-letter]").forEach(function (el) { el.addEventListener("click", function (e) { if (e && e.stopPropagation) e.stopPropagation(); closeLetter(); }); });
    var thanks = $(".letter-thanks");
    if (thanks) thanks.addEventListener("click", function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      if (e && e.preventDefault) e.preventDefault();
      /* closes ONLY the letter and returns to the 5-envelope screen; no page change */
      closeLetter(); haptic();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape") return;
      if (modal && modal.classList.contains("open")) closeLetter();
      closeFullscreen();
    });

    /* ================= SOUND ================= */
    function playChime() {
      try {
        var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
        var ctx = new AC(); if (ctx.state === "suspended" && ctx.resume) ctx.resume();
        var osc = ctx.createOscillator(); var gain = ctx.createGain();
        osc.type = "sine"; osc.frequency.setValueAtTime(660, ctx.currentTime); osc.frequency.exponentialRampToValueAtTime(990, ctx.currentTime + 0.18);
        gain.gain.setValueAtTime(0.0001, ctx.currentTime); gain.gain.exponentialRampToValueAtTime(0.05, ctx.currentTime + 0.02); gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.38);
        osc.connect(gain); gain.connect(ctx.destination); osc.start(); osc.stop(ctx.currentTime + 0.4);
        setTimeout(function () { try { ctx.close(); } catch (e) {} }, 650);
      } catch (e) {}
    }
    $$(".sound-ctl .ctl").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var wasOn = btn.getAttribute("aria-pressed") === "true";
        btn.setAttribute("aria-pressed", String(!wasOn)); btn.classList.toggle("is-on", !wasOn); btn.classList.toggle("is-off", wasOn);
        if (!wasOn) playChime();
      });
    });

    /* ================= GAME (procedural Three.js scene) ================= */
    function game3() { return (window.Blocks3D && window.Blocks3D.game) || null; }
    function startGame() {
      if (!gameField || game.running) return;
      game.running = true; game.paused = false; gameField.classList.remove("paused");
      if (gamePause) { gamePause.classList.remove("is-paused"); gamePause.setAttribute("aria-pressed", "false"); }
      var g = game3();
      if (g) {
        game.score = 0;
        if (gameScore) gameScore.textContent = "Счёт: 0";
        g.start(function (n) {
          game.score = n;
          if (gameScore) gameScore.textContent = "Счёт: " + n;
          haptic(8);
        }, reduceMotion);
        g.onWin = function () {
          var gw = $("#game-win");
          if (gw) { gw.classList.add("show"); gw.setAttribute("aria-hidden", "false"); }
        };
        var gwc = $("#game-win-continue");
        if (gwc) gwc.onclick = function () {
          stopGame();
          var gw = $("#game-win");
          if (gw) { gw.classList.remove("show"); gw.setAttribute("aria-hidden", "true"); }
          /* strictly the next slide (currentSlide + 1), not the last page */
          scrollToScreen(current + 1);
        };
      }
    }
    function stopGame() {
      game.running = false; game.paused = false;
      if (gameField) gameField.classList.remove("paused");
      var g = game3();
      if (g) g.stop();
    }
    if (gamePause) gamePause.addEventListener("click", function () {
      if (!game.running) return; game.paused = !game.paused; gameField.classList.toggle("paused", game.paused);
      gamePause.classList.toggle("is-paused", game.paused); gamePause.setAttribute("aria-pressed", String(game.paused));
      var g = game3(); if (g) g.setPaused(game.paused);
    });
    if (gameExit) gameExit.addEventListener("click", function () { stopGame(); haptic(); var timeline = $(".timeline-screen"); if (timeline) scrollToScreen(screens.indexOf(timeline)); });
  });
})();
