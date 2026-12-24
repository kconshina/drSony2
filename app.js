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
    /* Weak phones: fewer decorative DOM nodes and CSS-animated glyphs, so
       the compositor paints far less every frame. */
    var isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "") || (window.innerWidth || 0) < 768;
    var dustCount = isMobile ? 12 : 30;
    var heartsCount = isMobile ? 8 : 20;
    var petalsCount = isMobile ? 7 : 16;
    var finalStarsCount = isMobile ? 24 : 60;
    var dust = $("#dust");
    if (dust) {
      for (var i = 0; i < dustCount; i++) {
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
      for (var j = 0; j < heartsCount; j++) {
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
      for (var k = 0; k < petalsCount; k++) {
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
      for (var m = 0; m < finalStarsCount; m++) {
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
      /* leaving the splash while holding / cracking: cleanly restore the heart */
      if (current === 0 && index !== 0) resetHold();
      current = index;
      /* leaving the gallery while its fullscreen view is open: restore the normal slide */
      if (gallery && gallery.classList.contains("is-full") && screens[index] !== gallery) closeFullscreen();
      screens.forEach(function (s, i) {
        s.classList.remove("is-leaving");
        s.classList.toggle("is-active", i === index);
      });
      updateNav();
      /* 3D render-on-demand: pause every hidden slide, run only the active one */
      if (window.Lib3D && window.Lib3D.syncActiveStages) window.Lib3D.syncActiveStages();
      /* nudge stages to re-measure (needed only where ResizeObserver is absent) */
      try { window.dispatchEvent(new Event("resize")); } catch (e) {}
      /* hide win overlay when (re)entering the game */
      var gw = $("#game-win");
      if (gw) gw.classList.remove("show");
      if (screens[index].classList.contains("game-screen")) startGame();
      else if (game.running) stopGame();
    }

    function screenIndexOf(el) { var s = el.closest ? el.closest(".screen") : null; return s ? screens.indexOf(s) : current; }
    function nextFrom(el) { scrollToScreen(screenIndexOf(el) + 1); }
    function prevFrom(el) { scrollToScreen(screenIndexOf(el) - 1); }

    $$(".scroll-down").forEach(function (el) {
      el.addEventListener("click", function () { haptic(8); nextFrom(el); });
      el.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); nextFrom(el); } });
    });
    $$(".next-step").forEach(function (el) { el.addEventListener("click", function () { haptic(); nextFrom(el); }); });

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

    /* ================= SPLASH: HOLD-TO-CRACK HEART =================
       pointerdown starts a ~1.4 s hold; releasing early eases the ring and
       the 3D heart back to rest; at 100% the heart splits, the golden "18"
       flashes, a 3D firework fires and after 0.85 s the deck auto-advances. */
    var HOLD_MS = 1400;            /* full hold duration */
    var HOLD_RELEASE_MS = 420;     /* smooth reset when released early */
    var CRACK_ADVANCE_MS = 850;    /* auto-advance delay after the split */
    var HINT_IDLE = 'Зажми и удерживай сердце, чтобы открыть сюрприз <span class="pink">♡</span>';
    var HINT_CRACK = 'Открываю твой сюрприз… <span class="pink">♡</span>';
    var holdStage = $("#splash-heart");
    var holdHint = $("#splash-hint");
    var hold = {
      holding: false,
      progress: 0,
      cracking: false,
      raf: 0,
      last: 0,
      timer: 0
    };

    function hold3d() { return window.Surprise3D || null; }

    function paintHold() {
      if (holdStage) holdStage.style.setProperty("--hold", hold.progress.toFixed(4));
      var s3 = hold3d();
      if (s3) s3.setHold(hold.progress, hold.holding);
    }

    function holdTick(now) {
      hold.raf = 0;
      /* real-time hold progress: a generous cap keeps the ~1.4 s duration
         accurate even on slow frames (e.g. while shaders compile) */
      var dt = Math.min(0.5, Math.max(0, (now - hold.last) / 1000));
      hold.last = now;
      if (hold.cracking) return;
      if (hold.holding) {
        hold.progress += (dt * 1000) / HOLD_MS;
        if (hold.progress >= 1) {
          hold.progress = 1;
          paintHold();
          triggerCrack();
          return;
        }
      } else {
        hold.progress -= (dt * 1000) / HOLD_RELEASE_MS;
        if (hold.progress <= 0) {
          hold.progress = 0;
          paintHold();
          return;
        }
      }
      paintHold();
      hold.raf = requestAnimationFrame(holdTick);
    }

    function ensureHoldTick() {
      if (hold.raf || hold.cracking) return;
      hold.last = performance.now();
      hold.raf = requestAnimationFrame(holdTick);
    }

    function startHold(e) {
      if (!holdStage || hold.cracking) return;
      if (e && e.type === "pointerdown") {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        if (e.preventDefault) e.preventDefault();
      }
      if (hold.holding) return;
      hold.holding = true;
      holdStage.classList.add("is-holding");
      if (holdHint) holdHint.classList.add("is-holding");
      haptic(8);
      ensureHoldTick();
    }

    function stopHold() {
      if (!hold.holding || hold.cracking) return;
      hold.holding = false;
      if (holdStage) holdStage.classList.remove("is-holding");
      if (holdHint) holdHint.classList.remove("is-holding");
      ensureHoldTick();
    }

    function clearHoldTimer() {
      if (hold.timer) { clearTimeout(hold.timer); hold.timer = 0; }
    }

    function triggerCrack() {
      if (hold.cracking) return;
      hold.cracking = true;
      hold.holding = false;
      clearHoldTimer();
      if (holdStage) {
        holdStage.classList.remove("is-holding");
        holdStage.classList.add("is-cracking");
      }
      var splash = holdStage ? holdStage.closest(".screen") : null;
      if (splash) splash.classList.add("is-cracking");
      if (holdHint) {
        holdHint.classList.remove("is-holding");
        holdHint.classList.add("is-cracking");
        holdHint.innerHTML = HINT_CRACK;
      }
      var s3 = hold3d();
      if (s3) s3.crack();
      haptic(30);
      hold.timer = setTimeout(function () {
        hold.timer = 0;
        if (current !== 0) return;
        goTo(1);               /* leaving the splash also resets the hold state */
      }, CRACK_ADVANCE_MS);
    }

    function resetHold() {
      clearHoldTimer();
      if (hold.raf) { cancelAnimationFrame(hold.raf); hold.raf = 0; }
      hold.holding = false;
      hold.cracking = false;
      hold.progress = 0;
      if (holdStage) holdStage.classList.remove("is-holding", "is-cracking");
      var splash = holdStage ? holdStage.closest(".screen") : null;
      if (splash) splash.classList.remove("is-cracking");
      if (holdHint) {
        holdHint.classList.remove("is-holding", "is-cracking");
        holdHint.innerHTML = HINT_IDLE;
      }
      if (holdStage) holdStage.style.setProperty("--hold", "0");
      var s3 = hold3d();
      if (s3) s3.reset();
    }

    if (holdStage) {
      holdStage.addEventListener("pointerdown", startHold);
      holdStage.addEventListener("pointerup", stopHold);
      holdStage.addEventListener("pointercancel", stopHold);
      holdStage.addEventListener("pointerleave", stopHold);
      holdStage.addEventListener("contextmenu", function (e) { e.preventDefault(); });
      holdStage.addEventListener("keydown", function (e) {
        if (e.key !== " " && e.key !== "Enter" && e.key !== "Spacebar") return;
        e.preventDefault();
        if (e.repeat) return;
        startHold(e);
      });
      holdStage.addEventListener("keyup", function (e) {
        if (e.key !== " " && e.key !== "Enter" && e.key !== "Spacebar") return;
        e.preventDefault();
        stopHold();
      });
      holdStage.addEventListener("blur", stopHold);
      window.addEventListener("pointerup", function () { if (hold.holding) stopHold(); });
      window.addEventListener("pointercancel", function () { if (hold.holding) stopHold(); });
      window.addEventListener("blur", function () { if (hold.holding) stopHold(); });
      paintHold();
    }

    scrollToScreen(0);

    /* ================= GALLERY: REAL PHOTOS IN A TINDER-STYLE SWIPE DECK =================
       All real photos from ./photos.js live in one endless polaroid stack.
       Only four DOM cards are ever created: the card that flies off the top
       is recycled to the bottom of the stack with the next unseen photo, so
       just a handful of images is ever decoded at once (fast on any phone).
       Swipe left / "›"         -> the top card flies away and the next photo rises.
       Swipe right / "‹"        -> the stack sinks and the previous photo glides in. */
    var galleryPhotos = (window.GALLERY_PHOTOS || []).filter(function (photo) {
      return !!(photo && photo.src);
    });
    var swipeDeck = $("#swipe-deck");
    var galleryStatus = $("#gallery-status");
    var galleryCount = $("#gallery-count");
    var galleryFill = $("#gallery-meter-fill");
    var galleryCards = [];
    var GALLERY_POOL = 4;
    var SWIPE_DIST = 72;       /* px a card must travel to fly away */
    var SWIPE_VELOCITY = 0.55; /* px / ms flick threshold */
    var FLY_MS = 380;          /* must match the .is-flying CSS transition */
    var PREV_MS = 440;         /* must match the default .swipe-card transition */
    var galleryTotal = galleryPhotos.length;
    var galleryTop = 0;
    var gallerySwiping = false;
    var galleryTimer = 0;
    var preloadedPhotos = {};
    var drag = {
      active: false, id: null, card: null,
      startX: 0, startY: 0, dx: 0, dy: 0, startT: 0, width: 280
    };

    function wrapPhoto(index) {
      if (!galleryTotal) return 0;
      return ((index % galleryTotal) + galleryTotal) % galleryTotal;
    }
    function cardAtOffset(offset) {
      return galleryCards[offset] || null;
    }
    function cancelSwipeTimer() {
      if (galleryTimer) { clearTimeout(galleryTimer); galleryTimer = 0; }
    }
    function preloadPhoto(index) {
      if (!galleryTotal) return;
      var photo = galleryPhotos[wrapPhoto(index)];
      if (!photo || preloadedPhotos[photo.src]) return;
      var image = new Image();
      image.decoding = "async";
      image.src = photo.src;
      preloadedPhotos[photo.src] = image;
    }
    function createGalleryCard() {
      var card = document.createElement("figure");
      card.className = "polaroid swipe-card";
      var shell = document.createElement("div");
      shell.className = "photo-shell";
      var frame = document.createElement("div");
      frame.className = "gallery-img";
      var image = document.createElement("img");
      image.className = "gallery-photo";
      image.alt = "";
      image.draggable = false;
      image.loading = "lazy";
      image.decoding = "async";
      image.setAttribute("loading", "lazy");
      image.setAttribute("decoding", "async");
      image.addEventListener("load", function () {
        image.classList.add("is-loaded");
        image.classList.remove("is-broken");
      });
      image.addEventListener("error", function () {
        image.classList.add("is-broken");
        image.classList.remove("is-loaded");
      });
      frame.appendChild(image);
      var shine = document.createElement("span");
      shine.className = "photo-shine";
      shine.setAttribute("aria-hidden", "true");
      var caption = document.createElement("figcaption");
      caption.className = "cap";
      shell.appendChild(frame);
      shell.appendChild(shine);
      shell.appendChild(caption);
      card.appendChild(shell);
      return card;
    }
    function setCaption(caption, text) {
      if (!caption) return;
      caption.textContent = "";
      caption.appendChild(document.createTextNode(text + " "));
      var heart = document.createElement("span");
      heart.className = "pink";
      heart.textContent = "♡";
      caption.appendChild(heart);
    }
    function paintCard(card, index) {
      if (!card) return;
      var photoIndex = wrapPhoto(index);
      var photo = galleryPhotos[photoIndex];
      if (!photo) return;
      var image = card.querySelector(".gallery-photo");
      var caption = card.querySelector(".cap");
      var frame = card.querySelector(".gallery-img");
      card.setAttribute("data-idx", String(photoIndex));
      if (image) {
        var source = photo.src;
        if (image.getAttribute("src") !== source) {
          image.classList.remove("is-loaded", "is-broken");
          image.setAttribute("src", source);
        }
      }
      if (frame) frame.setAttribute("aria-label", "Фото " + (photoIndex + 1) + ": " + photo.caption);
      setCaption(caption, photo.caption);
    }
    function updateMeter() {
      if (!galleryTotal) return;
      var number = wrapPhoto(galleryTop) + 1;
      if (galleryCount) galleryCount.textContent = number + " / " + galleryTotal;
      /* GPU-only meter: scaleX transform instead of animating layout width */
      if (galleryFill) galleryFill.style.transform = "scaleX(" + (number / galleryTotal).toFixed(4) + ")";
    }
    function announceCard() {
      if (!galleryStatus || !galleryTotal) return;
      var number = wrapPhoto(galleryTop) + 1;
      var photo = galleryPhotos[number - 1];
      galleryStatus.textContent = "Фото " + number + " из " + galleryTotal + (photo ? ": " + photo.caption : "");
    }
    function layoutStack(instant) {
      if (!swipeDeck || !galleryCards.length) return;
      if (instant) swipeDeck.classList.add("no-anim");
      galleryCards.forEach(function (card, slot) {
        card.classList.remove("pos-0", "pos-1", "pos-2", "pos-3", "is-top", "is-dragging", "is-flying", "is-promoting");
        card.classList.add("pos-" + slot);
        card.style.transform = "";
        card.style.opacity = "";
        var isTop = slot === 0;
        card.classList.toggle("is-top", isTop);
        card.setAttribute("aria-hidden", isTop ? "false" : "true");
        paintCard(card, galleryTop + slot);
      });
      updateMeter();
      /* warm the neighbours that are about to enter the stack */
      preloadPhoto(galleryTop - 1);
      preloadPhoto(galleryTop + GALLERY_POOL);
      preloadPhoto(galleryTop + GALLERY_POOL + 1);
      if (instant) { void swipeDeck.offsetWidth; swipeDeck.classList.remove("no-anim"); }
      announceCard();
    }

    /* live pointer drag: the top card tilts + follows the finger, the next one rises */
    function applyDrag() {
      var card = drag.card;
      if (!card) return;
      var dx = drag.dx, dy = drag.dy;
      var y = Math.max(-42, Math.min(42, dy * 0.22));
      var rot = Math.max(-18, Math.min(18, dx * 0.065));
      var lift = 1 + Math.min(0.025, Math.abs(dx) / 4500);
      card.style.transform = "translate3d(" + dx.toFixed(2) + "px," + y.toFixed(2) + "px,0) rotate(" + rot.toFixed(2) + "deg) scale(" + lift.toFixed(4) + ")";
      var t = Math.min(1, Math.abs(dx) / 150);
      var next = cardAtOffset(1);
      if (next) {
        /* matches the resting .pos-1 values (10px / 2.2deg / 0.955) so the
           second card lifts straight from its stacked pose with no jump */
        var ny = 10 * (1 - t);
        var ns = 0.955 + 0.045 * t;
        var nr = 2.2 * (1 - t);
        next.style.transform = "translate3d(0," + ny.toFixed(2) + "px,0) rotate(" + nr.toFixed(2) + "deg) scale(" + ns.toFixed(4) + ")";
      }
    }

    /* next photo: the top card (with its real photo inside) flies off-screen,
       the rest of the stack rises, and the flown card is recycled to the
       bottom of the stack carrying the next unseen photo */
    function flyOut(card, direction, dyValue) {
      if (!card || gallerySwiping || galleryCards.length < 2) return;
      gallerySwiping = true;
      var width = card.offsetWidth || 280;
      var outX = direction * (width * 1.55 + 190);
      var outY = Math.max(-42, Math.min(42, (dyValue || 0) * 0.2));
      var outRot = direction * 24;
      card.classList.remove("is-dragging");
      card.classList.add("is-flying");
      var next = cardAtOffset(1);
      if (next) {
        next.classList.remove("is-promoting");
        next.style.transform = "";
        next.style.opacity = "";
        next.classList.add("is-promoting");
      }
      void card.offsetWidth; /* commit the current frame so the fly-off transitions */
      card.style.transform = "translate3d(" + outX.toFixed(1) + "px," + outY.toFixed(1) + "px,0) rotate(" + outRot + "deg) scale(.95)";
      card.style.opacity = "0";
      haptic(8);
      cancelSwipeTimer();
      galleryTimer = setTimeout(function () {
        galleryTimer = 0;
        var flyingCard = galleryCards.shift();
        if (flyingCard) flyingCard.classList.add("snap");
        galleryCards.push(flyingCard);
        galleryTop += 1;
        gallerySwiping = false;
        layoutStack(false);
        /* the flown card is parked at the bottom of the stack without any
           fly-back animation; the next card's rise to the top stays smooth */
        if (flyingCard) {
          void flyingCard.offsetWidth;
          flyingCard.classList.remove("snap");
        }
      }, FLY_MS);
    }

    /* previous photo: the stack sinks one step and a recycled card carrying
       the previous photo glides in from off-screen right */
    function bringPrevious() {
      if (gallerySwiping || galleryCards.length < 2) return;
      gallerySwiping = true;
      cancelSwipeTimer();
      var incoming = galleryCards.pop();
      galleryCards.unshift(incoming);
      galleryTop -= 1;
      layoutStack(false);
      /* start the incoming card off-screen with transitions disabled, then
         release it in the next frame so it sweeps smoothly to the top */
      var width = incoming.offsetWidth || 280;
      var startX = width * 1.55 + 190;
      incoming.classList.add("snap");
      incoming.style.transform = "translate3d(" + startX.toFixed(1) + "px,0,0) rotate(24deg) scale(.95)";
      incoming.style.opacity = "0";
      void incoming.offsetWidth;
      incoming.classList.remove("snap");
      incoming.style.transform = "";
      incoming.style.opacity = "";
      haptic(8);
      galleryTimer = setTimeout(function () {
        galleryTimer = 0;
        gallerySwiping = false;
      }, PREV_MS);
    }

    function slideNext() {
      if (gallerySwiping || !galleryCards.length) return;
      flyOut(galleryCards[0], -1, 0);
    }
    function slidePrevious() {
      if (gallerySwiping || galleryCards.length < 2) return;
      bringPrevious();
    }

    function onCardDown(e) {
      var card = e.currentTarget;
      if (!card.classList.contains("is-top") || gallerySwiping) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      drag.active = true;
      drag.id = e.pointerId;
      drag.card = card;
      drag.startX = e.clientX;
      drag.startY = e.clientY;
      drag.dx = 0;
      drag.dy = 0;
      drag.startT = performance.now();
      drag.width = card.offsetWidth || 280;
      card.classList.remove("is-promoting");
      card.classList.add("is-dragging");
      if (swipeDeck) swipeDeck.classList.add("is-dragging");
      try { card.setPointerCapture(e.pointerId); } catch (err) {}
      if (e.cancelable) e.preventDefault();
    }
    function onCardMove(e) {
      if (!drag.active || e.pointerId !== drag.id) return;
      drag.dx = e.clientX - drag.startX;
      drag.dy = e.clientY - drag.startY;
      if (e.cancelable) e.preventDefault();
      applyDrag();
    }
    function onCardUp(e) {
      if (!drag.active || e.pointerId !== drag.id || e.currentTarget !== drag.card) return;
      var card = drag.card;
      var dx = drag.dx, dy = drag.dy;
      var elapsed = Math.max(1, performance.now() - drag.startT);
      var velocity = dx / elapsed;
      drag.active = false;
      drag.id = null;
      drag.card = null;
      try { card.releasePointerCapture(e.pointerId); } catch (err) {}
      var inFull = !!(gallery && gallery.classList.contains("is-full"));
      var next = cardAtOffset(1);
      if (next) { next.style.transform = ""; next.style.opacity = ""; }
      if (swipeDeck) swipeDeck.classList.remove("is-dragging");
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) {
        /* simple tap: snap back, and close the fullscreen view if it is open */
        card.classList.remove("is-dragging");
        card.style.transform = "";
        if (inFull) closeFullscreen();
        return;
      }
      var passed = Math.abs(dx) > SWIPE_DIST || Math.abs(velocity) > SWIPE_VELOCITY;
      if (passed && dx > 0) {
        /* swipe right: previous photo glides in over the sinking stack */
        bringPrevious();
      } else if (passed) {
        /* swipe left: the current photo flies away, next photo rises */
        flyOut(card, -1, dy);
      } else {
        /* early release: spring smoothly back into the stack */
        card.classList.remove("is-dragging");
        card.style.transform = "";
      }
    }
    function onCardCancel(e) {
      if (!drag.active || e.pointerId !== drag.id) return;
      var card = drag.card;
      drag.active = false;
      drag.id = null;
      drag.card = null;
      if (card) { card.classList.remove("is-dragging"); card.style.transform = ""; }
      if (swipeDeck) swipeDeck.classList.remove("is-dragging");
      var next = cardAtOffset(1);
      if (next) { next.style.transform = ""; next.style.opacity = ""; }
    }

    if (swipeDeck && galleryTotal) {
      for (var gallerySlot = 0; gallerySlot < GALLERY_POOL; gallerySlot++) {
        var galleryCard = createGalleryCard();
        swipeDeck.appendChild(galleryCard);
        galleryCards.push(galleryCard);
      }
      galleryCards.forEach(function (card) {
        card.addEventListener("pointerdown", onCardDown);
        card.addEventListener("pointermove", onCardMove);
        card.addEventListener("pointerup", onCardUp);
        card.addEventListener("pointercancel", onCardCancel);
        card.addEventListener("lostpointercapture", onCardCancel);
      });
      $$(".gallery-wrap .nav-l").forEach(function (button) { button.addEventListener("click", slidePrevious); });
      $$(".gallery-wrap .nav-r").forEach(function (button) { button.addEventListener("click", slideNext); });
      layoutStack(true);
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
        haptic(8);
      });
      /* fullscreen: a tap anywhere on the empty backdrop closes the view too
         (a simple tap on the card itself is handled in onCardUp) */
      gallery.addEventListener("pointerdown", function (e) {
        if (!gallery.classList.contains("is-full")) return;
        if (e.target.closest && e.target.closest(".swipe-card, .square-btn, .gallery-wrap .nav, .gallery-meter")) return;
        closeFullscreen();
      });
    }

    /* ================= CLICKER ================= */
    var clickerHeart = $(".clicker .neon-heart");
    if (clickerHeart) {
      clickerHeart.addEventListener("click", function (e) {
        /* smooth 3D pulse + rising swarm of small hearts. The scene checks the
           pointer position with a Raycaster against the real ruby heart gem,
           so only a click on the crystal counts (keyboard activation always
           works; a click on the empty corners around the gem does nothing). */
        var hit = true;
        if (window.Blocks3D && window.Blocks3D.clickerBurst) hit = window.Blocks3D.clickerBurst(e);
        if (hit === false) return;
        haptic(14);
        /* reveal + re-pulse the reaction label */
        var answer = $(".clicker .answer");
        if (answer) {
          answer.classList.remove("is-shown", "answer-pop");
          void answer.offsetWidth;
          answer.classList.add("is-shown", "answer-pop");
        }
      });
    }

    /* ================= LIVE RELATIONSHIP TIMER =================
       Counts from the fixed moment we started dating, in real time:
       days / hours / minutes / seconds, refreshed by setInterval(1000). */
    var LOVE_START = new Date("2026-11-06T22:16:00");
    var timeEls = {
      days: $("#time-days"),
      hours: $("#time-hours"),
      minutes: $("#time-minutes"),
      seconds: $("#time-seconds")
    };
    function pad2(n) { return n < 10 ? "0" + n : String(n); }
    function paintLoveTimer() {
      if (!timeEls.days) return;
      var elapsed = Date.now() - LOVE_START.getTime();
      if (!isFinite(elapsed) || elapsed < 0) elapsed = 0;
      var totalSec = Math.floor(elapsed / 1000);
      var days = Math.floor(totalSec / 86400);
      var rem = totalSec - days * 86400;
      var hours = Math.floor(rem / 3600);
      rem -= hours * 3600;
      var minutes = Math.floor(rem / 60);
      var seconds = rem - minutes * 60;
      timeEls.days.textContent = String(days);
      timeEls.hours.textContent = pad2(hours);
      timeEls.minutes.textContent = pad2(minutes);
      timeEls.seconds.textContent = pad2(seconds);
    }
    if (timeEls.days) {
      paintLoveTimer();
      window.setInterval(paintLoveTimer, 1000);
      document.addEventListener("visibilitychange", function () {
        if (!document.hidden) paintLoveTimer();
      });
    }

    /* ================= COMPLIMENTS CARDS ================= */
    $$(".card-flip").forEach(function (c) {
      c.addEventListener("click", function () {
        var flipped = c.classList.toggle("flipped");
        c.setAttribute("aria-pressed", String(flipped));
        haptic(8);
      });
    });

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
