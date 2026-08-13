/* K-Stop — nav, scroll-dealt step deck, lightbox, reveals.
   No dependencies. */

(function () {
  'use strict';

  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var clamp = function (v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; };

  /* ---------- Pin progress ----------
     0 when a sticky child first pins, 1 when it lets go, measured
     from layout: the run is the container's height less the sticky
     box and its top offset.

     window.innerHeight can't stand in for that box on a phone. The
     pins are sized in vh/svh, which never move, but innerHeight
     shrinks and grows by the height of the URL bar as it slides
     away and comes back. Dividing by it meant the denominator
     changed mid-scroll, so progress jumped a few percent every time
     the bar moved — the video scrub snapped forward and the deck
     re-dealt itself under the thumb. */
  var pinProgress = function (wrap, sticky) {
    var top = parseFloat(getComputedStyle(sticky).top) || 0;
    var run = wrap.offsetHeight - sticky.offsetHeight - top;
    if (run <= 0) return 0;
    return clamp((top - wrap.getBoundingClientRect().top) / run, 0, 1);
  };

  /* ---------- Body scroll lock ----------
     Shared by the intro and the lightbox. The body is pinned by CSS
     and offset by the saved position, so the view doesn't move; the
     position is put back when the lock lifts. */

  var lockedY = 0;

  /* The step deck takes the page over while it is dealing cards, and
     anything else that scrolls has to stand down for that. Both hooks
     are replaced further down — by the deck and by the smooth
     scroller — and are no-ops until then. */
  var pageHeld = function () { return false; };
  var onPageJump = function () {};

  /* Moves the window with no animation. The root carries
     scroll-behavior:smooth for touch devices, which would otherwise
     animate jumps that have to land instantly. Anything easing the
     page is resynced on the spot rather than waiting for the scroll
     event, which lands a frame too late to stop it fighting back. */
  var jumpTo = function (y) {
    var root = document.documentElement;
    var prev = root.style.scrollBehavior;
    root.style.scrollBehavior = 'auto';
    window.scrollTo(0, y);
    root.style.scrollBehavior = prev;
    onPageJump();
  };

  var lockScroll = function () {
    if (document.body.classList.contains('is-locked')) return;
    lockedY = window.scrollY;
    document.body.style.top = -lockedY + 'px';
    document.body.classList.add('is-locked');
  };

  var unlockScroll = function () {
    if (!document.body.classList.contains('is-locked')) return;
    document.body.classList.remove('is-locked');
    document.body.style.top = '';
    jumpTo(lockedY);
  };

  var maxScroll = function () {
    return Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
  };

  /* ---------- Anchor seek ----------
     A nav or hero link moves the page across everything between here
     and the target, and the step deck sits in the middle of that. The
     deck takes the page over whenever it sees the scroll arrive inside
     its pin, which it can't tell apart from someone scrolling in — so
     "Visit K-STOP" was parking on the cards halfway down.

     A seek says where the page is headed. Anything that would grab it
     on the way stands down until it lands, and the reader touching
     anything ends the seek, because that is them taking over. */

  var SEEK_QUIET = 200;  // ms of stillness that ends a seek
  var SEEK_MAX = 3000;   // and the cap, however long the trip

  var seekTo = -1;
  var seekCap = 0;       // 0 when no seek is running
  var seekIdle = 0;

  var seeking = function () { return seekCap !== 0; };

  var endSeek = function () {
    seekCap = 0;
    seekTo = -1;
    if (seekIdle) { clearTimeout(seekIdle); seekIdle = 0; }
  };

  // The page stopping is the other way a seek ends: a target that moved
  // under a late-loading image is never reached exactly.
  var armSeekIdle = function () {
    if (seekIdle) clearTimeout(seekIdle);
    seekIdle = setTimeout(endSeek, SEEK_QUIET);
  };

  var beginSeek = function (y) {
    seekTo = y;
    seekCap = Date.now() + SEEK_MAX;
    armSeekIdle();
  };

  /* Registered before the deck's own scroll handler, and that ordering
     matters: arriving clears the seek in the same event that the deck
     then reads, so a link pointing at the deck still hands it the page
     on landing instead of a frame later. */
  window.addEventListener('scroll', function () {
    if (!seekCap) return;
    if (Date.now() > seekCap || Math.abs(window.scrollY - seekTo) <= 2) endSeek();
    else armSeekIdle();
  }, { passive: true });

  ['wheel', 'touchstart', 'keydown', 'mousedown'].forEach(function (ev) {
    window.addEventListener(ev, endSeek, { passive: true });
  });

  /* Set by the smooth scroller below when it's running. Without it the
     browser does the travelling — CSS scroll-behavior on touch — and
     the click is left alone. */
  var easeTo = null;

  document.addEventListener('click', function (e) {
    var link = e.target.closest && e.target.closest('a[href^="#"]');
    if (!link) return;

    var id = link.getAttribute('href');
    if (id === '#' || id.length < 2) return;

    var dest = document.querySelector(id);
    if (!dest) return;

    var pad = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
    var y = clamp(window.scrollY + dest.getBoundingClientRect().top - pad, 0, maxScroll());

    beginSeek(y);
    if (!easeTo) return;

    e.preventDefault();
    easeTo(y);
  });

  /* ---------- Smooth scroll ----------
     Eases the window toward a target position instead of jumping.
     Deliberately kept off touch devices (native momentum is better
     than anything we'd fake) and off for reduced-motion.

     It drives the real window scroll rather than transforming a
     wrapper, so position:sticky, the scrollbar, find-in-page and
     anchor offsets all keep working. */

  var EASE = 0.12;      // higher = snappier, lower = floatier
  var WHEEL_MULT = 1;
  var LINE_HEIGHT = 16; // for deltaMode 1 (lines) wheel events

  var smoothOK = !reduced && window.matchMedia('(pointer: fine)').matches;

  if (smoothOK) {
    document.documentElement.classList.add('has-smooth');

    var sTarget = window.scrollY;
    var sCurrent = sTarget;
    var sFrame = null;
    var sLastSet = Math.round(sCurrent);

    var sTick = function () {
      sCurrent += (sTarget - sCurrent) * EASE;
      if (Math.abs(sTarget - sCurrent) < 0.4) sCurrent = sTarget;

      sLastSet = Math.round(sCurrent);
      window.scrollTo(0, sLastSet);

      sFrame = sCurrent !== sTarget ? requestAnimationFrame(sTick) : null;
    };

    var kick = function () {
      if (sFrame === null) sFrame = requestAnimationFrame(sTick);
    };

    var locked = function () { return document.body.classList.contains('is-locked'); };

    // Whatever moved the page out from under us — a jump, the deck
    // handing control back — this puts the easing back on it.
    onPageJump = function () {
      sTarget = sCurrent = window.scrollY;
      sLastSet = Math.round(sCurrent);
      if (sFrame !== null) { cancelAnimationFrame(sFrame); sFrame = null; }
    };

    window.addEventListener('wheel', function (e) {
      if (locked() || e.ctrlKey) return;  // ctrl+wheel is zoom — leave it

      /* The deck's own handler sits deeper in the tree, so it has
         already had this event and decided whether to keep it. While
         it is holding the page we must not ease underneath it — and
         the gesture it lets through is the one that frees the page,
         which lands here with the scroll already parked at the pin's
         edge for us to carry on from. */
      if (pageHeld()) return;

      e.preventDefault();
      var d = e.deltaY * (e.deltaMode === 1 ? LINE_HEIGHT : 1) * WHEEL_MULT;
      sTarget = clamp(sTarget + d, 0, maxScroll());
      kick();
    }, { passive: false });

    // Anything that moves the page by other means — scrollbar drag,
    // keyboard, find-in-page, our own focus handlers — resyncs us.
    window.addEventListener('scroll', function () {
      if (Math.abs(window.scrollY - sLastSet) <= 1) return;
      sTarget = sCurrent = window.scrollY;
      if (sFrame !== null) { cancelAnimationFrame(sFrame); sFrame = null; }
    }, { passive: true });

    window.addEventListener('resize', function () {
      sTarget = clamp(sTarget, 0, maxScroll());
    });

    // Anchor links, eased through the same pipe. The click itself is
    // handled up with the seek that announces it.
    easeTo = function (y) {
      sTarget = y;
      kick();
    };
  }

  /* ---------- Hero entrance ----------
     The hero fades in on .hero-ready. It waits for the intro cover
     to clear rather than running on load, or a first-time visitor
     would spend the whole entrance staring at a full-screen video
     and arrive at a hero that had already finished animating. */

  var revealHero = function () {
    document.documentElement.classList.add('hero-ready');
  };

  /* ---------- Intro ----------
     Plays the ramyeon build once per session then reveals the page.
     Every exit path is covered: it ends, the user skips, the user
     interacts, or a hard timeout fires. It must never trap anyone. */

  var intro = document.getElementById('intro');

  if (intro) {
    var introVideo = document.getElementById('introVideo');
    var introSkip = document.getElementById('introSkip');
    var seen = false;
    try { seen = sessionStorage.getItem('kstop-intro') === '1'; } catch (e) {}

    var dismissIntro = function () {
      if (intro.classList.contains('is-done')) return;
      intro.classList.add('is-done');
      unlockScroll();
      revealHero();
      try { sessionStorage.setItem('kstop-intro', '1'); } catch (e) {}
      if (introVideo) { try { introVideo.pause(); } catch (e) {} }
      // Drop it from the DOM once the fade finishes.
      setTimeout(function () { if (intro.parentNode) intro.parentNode.removeChild(intro); }, 800);
      window.removeEventListener('keydown', onIntroKey);
      window.removeEventListener('wheel', dismissIntro);
      window.removeEventListener('touchmove', dismissIntro);
    };

    var onIntroKey = function () { dismissIntro(); };

    if (seen || reduced) {
      // Never runs for a returning visitor or a reduced-motion user.
      intro.parentNode.removeChild(intro);
      revealHero();
    } else {
      // Top first, then lock, so the intro releases to the top of the
      // page rather than to wherever a reload restored us.
      window.scrollTo(0, 0);
      lockScroll();

      introSkip.addEventListener('click', dismissIntro);
      window.addEventListener('keydown', onIntroKey);
      window.addEventListener('wheel', dismissIntro, { passive: true });
      window.addEventListener('touchmove', dismissIntro, { passive: true });

      if (introVideo) {
        // 5s is long for a cover; 1.5x keeps the whole build but lands ~3.4s.
        introVideo.playbackRate = 1.5;
        introVideo.addEventListener('ended', dismissIntro);
        introVideo.addEventListener('error', dismissIntro);

        var playAttempt = introVideo.play();
        if (playAttempt && playAttempt.catch) {
          // Autoplay refused (data saver, battery saver) — don't stall.
          playAttempt.catch(function () { dismissIntro(); });
        }
      }

      // Backstop: whatever happens, the page is usable by 6s.
      setTimeout(dismissIntro, 6000);
    }
  } else {
    // No cover in the markup at all — nothing to wait for.
    revealHero();
  }

  /* ---------- Mobile nav ---------- */
  var toggle = document.getElementById('navToggle');
  var links = document.getElementById('navLinks');

  if (toggle && links) {
    toggle.addEventListener('click', function () {
      var open = links.classList.toggle('is-open');
      toggle.setAttribute('aria-expanded', String(open));
    });

    links.addEventListener('click', function (e) {
      if (e.target.tagName === 'A') {
        links.classList.remove('is-open');
        toggle.setAttribute('aria-expanded', 'false');
      }
    });
  }

  /* ---------- Solidify the nav past the hero fold ---------- */
  var nav = document.getElementById('nav');
  if (nav) {
    var onNavScroll = function () {
      nav.classList.toggle('is-stuck', window.scrollY > 40);
    };
    window.addEventListener('scroll', onNavScroll, { passive: true });
    onNavScroll();
  }

  /* ---------- Scroll-scrubbed ramyeon build ----------
     Scroll progress across the pinned section maps onto
     video.currentTime, so the bowl assembles under the user's thumb. */

  var buildWrap = document.querySelector('.build');
  var buildSticky = buildWrap ? buildWrap.querySelector('.build__sticky') : null;
  var video = document.getElementById('buildVideo');
  var steps = buildWrap
    ? Array.prototype.slice.call(buildWrap.querySelectorAll('.build__steps li'))
    : [];

  if (buildWrap && buildSticky && video) {
    var duration = 0;
    var lastSeek = -1;

    var paintSteps = function (p) {
      var nowIndex = -1;
      steps.forEach(function (li, i) {
        var reachedAt = parseFloat(li.getAttribute('data-at'));
        var done = p >= reachedAt;
        li.classList.toggle('is-done', done);
        if (done) nowIndex = i;
      });
      steps.forEach(function (li, i) {
        li.classList.toggle('is-now', i === nowIndex);
      });
    };

    var renderBuild = function () {
      var p = pinProgress(buildWrap, buildSticky);

      if (duration) {
        // Stop a hair short of the end — seeking to exactly duration
        // can bounce back to frame 0 in some browsers.
        var t = p * (duration - 0.05);
        if (Math.abs(t - lastSeek) > 0.008) {
          lastSeek = t;
          try { video.currentTime = t; } catch (e) { /* not seekable yet */ }
        }
      }
      paintSteps(p);
    };

    var goStatic = function () {
      buildWrap.classList.add('is-static');
      steps.forEach(function (li) { li.classList.remove('is-now'); });
    };

    if (reduced) {
      goStatic();
    } else {
      // iOS won't seek a video it considers untouched; a muted
      // play/pause on the first interaction unlocks it.
      var primed = false;
      var prime = function () {
        if (primed) return;
        primed = true;
        var p = video.play();
        if (p && p.then) {
          p.then(function () { video.pause(); }).catch(function () {});
        }
      };
      ['touchstart', 'pointerdown', 'scroll'].forEach(function (evt) {
        window.addEventListener(evt, prime, { once: true, passive: true });
      });

      // The clip is ~1.1MB — too much to spend on first paint when it
      // sits below the fold. Pull the full file only once the section
      // is within about 1.5 viewports, which is well before it pins.
      if ('IntersectionObserver' in window) {
        var fetcher = new IntersectionObserver(function (entries) {
          if (!entries[0].isIntersecting) return;
          video.preload = 'auto';
          video.load();
          fetcher.disconnect();
        }, { rootMargin: '150% 0px 150% 0px' });
        fetcher.observe(buildWrap);
      } else {
        video.preload = 'auto';
      }

      var onMeta = function () {
        duration = video.duration || 0;
        renderBuild();
      };
      if (video.readyState >= 1) onMeta();
      else video.addEventListener('loadedmetadata', onMeta);

      // If the file can't decode, fall back to the poster frame.
      video.addEventListener('error', goStatic);

      var buildQueued = false;
      window.addEventListener('scroll', function () {
        if (buildQueued) return;
        buildQueued = true;
        requestAnimationFrame(function () {
          buildQueued = false;
          renderBuild();
        });
      }, { passive: true });

      window.addEventListener('resize', renderBuild);
      renderBuild();
    }
  }

  /* ---------- Step deck ----------
     A card is either fully on the stage or fully off it; CSS
     transitions carry the move between the two states.

     Which card is showing is driven by input, not by scroll position.
     Once the pin has the stage on screen the deck takes the page: the
     wheel, a swipe and the arrow keys are consumed instead of
     scrolling, and each gesture advances `step` by exactly one card.
     The next gesture is only accepted once that card's transition has
     finished, so a hard flick and a single wheel notch do the same
     thing — two cards never arrive together and none is ever skipped.
     Scroll is handed back to the page at either end of the deck.

     Reading scroll position instead was what this replaced. Progress
     across the pin is continuous, so a fast wheel could cross two or
     three bands between renders and deal that many cards in one frame.

     Wide screens lay the dealt cards out as a flat horizontal row,
     centred throughout: each card already on the stage slides half a
     step left as the next one arrives.

     Phones show one card at a time instead. A pile doesn't work here
     — every poster carries the same K-STOP masthead down to about
     38% of its height, so the sliver a stack can expose is identical
     on all six, and the crop can't be shifted far enough to reach
     the STEP band. One card takes the whole stage and the pips carry
     the position. */

  var deck = document.getElementById('deck');
  var deckSticky = deck ? deck.querySelector('.deck__sticky') : null;
  var deckStage = deck ? deck.querySelector('.deck__stage') : null;
  var cards = deck ? Array.prototype.slice.call(deck.querySelectorAll('.fcard')) : [];
  var caption = document.getElementById('deckCaption');
  var ruler = document.getElementById('deckRuler');

  /* Input tuning. A trackpad flick keeps firing wheel events for a
     second or more after the fingers lift, so a gesture isn't over
     when the deltas stop being large — it's over when they stop
     arriving. GESTURE_GAP is the quiet that ends one. */
  var WHEEL_MIN = 12;     // normalised px before a wheel counts as intent
  var GESTURE_GAP = 140;  // ms of silence that closes a gesture
  var SWIPE_MIN = 44;     // px of finger travel that commits a swipe
  var EDGE = 24;          // px of slack at each end of the pin
  var CATCH_QUIET = 300;  // ms of stillness that ends the momentum catch
  var CATCH_MAX = 2500;   // ms the catch can last however hard the fling

  /* Only a touch fling leaves momentum running that no handler can
     cancel. Everywhere else a page that moves while the deck is
     holding it is someone meaning to leave, and gets to.

     `any-pointer` rather than `pointer`: a laptop with a touchscreen
     reports a fine primary pointer and can still be flung, and being
     wrong that way costs a swallowed scrollbar drag, where the other
     way costs the whole deck. */
  var hasMomentum = window.matchMedia('(any-pointer: coarse)').matches;

  var live = false;

  if (deck && deckSticky && deckStage && cards.length && !reduced) {
    live = true;
    deck.classList.add('is-live');
  }

  var n = cards.length;
  var singleQuery = window.matchMedia('(max-width:780px)');

  var single = false; // phones: one card on the stage at a time
  var spread = 60;    // step between cards along the row
  var enter = 600;    // how far off-stage a card that isn't out waits
  var SLIDE = 44;     // how far a card slides as it arrives or leaves
  var step = -1;      // newest dealt card; -1 until the first paint
  var activeIndex = -1;

  // The machine: which card is up, whether it is still moving, and the
  // one direction allowed to be waiting behind it.
  var active = false;    // the deck holds the page and is eating input
  var armed = true;      // false between a release and leaving the pin
  var animating = false; // a card is mid-transition
  var queued = 0;        // pending direction, latest wins
  var lockY = 0;         // where the page is parked while active
  var catchUntil = 0;    // momentum is swallowed until this timestamp
  var catchCap = 0;      // and never past this one
  var wasOutside = true; // the page was last seen clear of the pin
  var moveMs = 500;      // longest card transition, read back from the CSS

  // Everything that scrolls checks this before touching the page.
  pageHeld = function () { return active; };

  var readMetrics = function () {
    single = singleQuery.matches;

    if (single) {
      // The card takes the stage, so its size comes from the height
      // flex leaves behind rather than a fixed clamp — that height is
      // whatever the caption, pips and hint don't need, and on a phone
      // with its URL bar showing there isn't much of it. Capped so a
      // narrow screen keeps a margin. Safe to measure before writing:
      // the card is positioned out of flow, so it can't feed back into
      // the height being read.
      var box = deckStage.getBoundingClientRect();
      var w = Math.min(box.height * 0.75, box.width - 48);
      deck.style.setProperty('--card-w', Math.max(140, w).toFixed(1) + 'px');
    } else {
      deck.style.removeProperty('--card-w');

      // The ruler is sized by the same custom property as the row, so
      // this reads the resolved px value rather than duplicating the
      // clamp() from the stylesheet.
      spread = 60;
      if (ruler) {
        var rw = ruler.getBoundingClientRect().width;
        if (rw > 0) spread = rw;
      }
      enter = Math.max(320, window.innerWidth * 0.6);
    }
  };

  /* The pips only mean anything once the deck is scroll-driven, so
     they're built here rather than sitting dead in the markup for
     no-JS and reduced-motion. The caption is already a live region
     announcing "Step N of 6" — these are the visual echo of it. */
  var pips = null;

  var buildPips = function () {
    if (!caption || pips) return;
    pips = document.createElement('ol');
    pips.className = 'deck__pips';
    pips.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < n; i++) {
      var li = document.createElement('li');
      li.textContent = String(i + 1);
      pips.appendChild(li);
    }
    caption.parentNode.insertBefore(pips, caption.nextSibling);
  };

  var setPips = function () {
    if (!pips) return;
    for (var i = 0; i < n; i++) {
      pips.children[i].classList.toggle('is-on', i === step);
      pips.children[i].classList.toggle('is-done', i < step);
    }
  };

  var setCaption = function (i) {
    if (!caption || i === activeIndex || !cards[i]) return;
    activeIndex = i;
    var c = cards[i];
    caption.querySelector('.deck__count').innerHTML =
      c.dataset.count.replace(/ of /, ' <span>of ') + '</span>';
    caption.querySelector('h3').textContent = c.dataset.title;
    caption.querySelector('.deck__desc').textContent = c.dataset.desc;
  };

  var paint = function () {
    for (var j = 0; j < n; j++) {
      var card = cards[j];
      var on = single ? j === step : j <= step;
      var tx = 0;
      var ty = 0;

      if (single) {
        // Finished cards leave upward, the ones still to come wait
        // just below — a short slide, since opacity does the hiding.
        if (!on) ty = j < step ? -SLIDE : SLIDE;
      } else {
        // Centred on the dealt subset: with `step` cards down, the
        // run spans 0..step, whose midpoint is step/2.
        tx = (j - step / 2) * spread + (on ? 0 : enter);
      }

      // A card at zero opacity still answers taps, and in single mode
      // it sits right on top of the one being read.
      card.classList.toggle('is-off', !on);

      card.style.setProperty('--tx', tx.toFixed(2));
      card.style.setProperty('--ty', ty.toFixed(2));
      card.style.setProperty('--sc', on ? '1' : (single ? '0.96' : '0.92'));
      card.style.setProperty('--op', on ? '1' : '0');
    }

    setPips();
    setCaption(step);
  };

  /* ---------- Pin geometry ----------
     Where the pin starts in document coordinates and how far it runs.
     The same two measurements pinProgress takes, kept apart here
     because the deck needs the ends themselves rather than a fraction
     between them. */
  var geom = function () {
    var top = parseFloat(getComputedStyle(deckSticky).top) || 0;
    return {
      run: deck.offsetHeight - deckSticky.offsetHeight - top,
      pinAt: deck.getBoundingClientRect().top + window.scrollY - top
    };
  };

  /* The lock lasts exactly as long as the CSS says the move does, read
     back from the card rather than repeated here so the two can't
     drift apart. */
  var readMoveMs = function () {
    var cs = getComputedStyle(cards[0]);
    var durs = String(cs.transitionDuration).split(',');
    var delays = String(cs.transitionDelay).split(',');
    var max = 0;

    for (var i = 0; i < durs.length; i++) {
      var t = (parseFloat(durs[i]) || 0) + (parseFloat(delays[i]) || 0);
      if (t > max) max = t;
    }
    return max > 0 ? max * 1000 : 500;
  };

  /* ---------- The move ----------
     One card at a time, and the lock is held until the transition that
     carries it has actually finished. */

  var endTimer = 0;
  var nextFrame = 0;

  var onTransitionEnd = function (e) {
    // Every card shares the one transition, so the arriving card
    // finishing means they all have. `.fcard__inner` has its own hover
    // transform which bubbles through here; the target check drops it.
    if (e.propertyName !== 'transform' || e.target !== cards[step]) return;
    settle();
  };

  var stopWait = function () {
    if (endTimer) { clearTimeout(endTimer); endTimer = 0; }
    if (nextFrame) { cancelAnimationFrame(nextFrame); nextFrame = 0; }
    deckStage.removeEventListener('transitionend', onTransitionEnd);
  };

  var waitForCard = function () {
    deckStage.addEventListener('transitionend', onTransitionEnd);
    // A card that happens to land where it already was never fires
    // transitionend at all, so this backstop lifts the lock either way.
    endTimer = setTimeout(settle, moveMs + 80);
  };

  var settle = function () {
    if (!animating) return;
    stopWait();

    var d = queued;
    queued = 0;

    if (!d) { animating = false; return; }

    /* Deal the queued card on the next frame rather than from inside
       this event: the transitionend events for the move that just
       finished are still being delivered, and one of them landing on
       the incoming card would read as it having already arrived. The
       lock stays on across the gap so nothing slips in. */
    nextFrame = requestAnimationFrame(function () {
      nextFrame = 0;
      animating = false;
      advance(d);
    });
  };

  var advance = function (dir) {
    var target = clamp(step + dir, 0, n - 1);
    if (target === step) return;

    animating = true;
    step = target;
    paint();
    parkForExit();
    waitForCard();
  };

  /* One direction can be waiting, and the latest one wins. Holding a
     count instead would let a long flick spend the rest of the deck. */
  var push = function (dir) {
    if (animating) queued = dir;
    else advance(dir);
  };

  // Tabbing to a card, or arriving at the pin from the far side, lands
  // on it directly rather than dealing every card in between.
  var jumpToCard = function (i) {
    stopWait();
    animating = false;
    queued = 0;

    i = clamp(i, 0, n - 1);
    if (i === step) return;

    animating = true;
    step = i;
    paint();
    parkForExit();
    waitForCard();
  };

  var atEnd = function (dir) {
    return !animating && !queued && (dir > 0 ? step >= n - 1 : step <= 0);
  };

  /* The gesture that eventually leaves has to flow straight out into
     the document, and it can't do that from the middle of the runway
     the pin still occupies. So the moment an end card lands, the page
     is walked to the boundary it will leave through — while the reader
     is watching a card move, not while they are mid-swipe.

     Nothing moves on screen: the stage is sticky the whole way along
     the run, so it sits in exactly the same place at either position.
     This used to be done in the release itself, where it added a
     screenful or three of scroll to whatever the leaving flick was
     already worth, and read as the page being shoved. */
  var parkForExit = function () {
    if (!active) return;

    var g = geom();
    if (g.run <= 0) return;

    // Short of the boundary itself, so a stray pixel of drift can't
    // tip the deck out of a pin it is still meant to be holding.
    var to = step <= 0 ? g.pinAt + EDGE
           : step >= n - 1 ? g.pinAt + g.run - EDGE
           : lockY;

    if (Math.abs(to - lockY) < 1) return;
    lockY = to;
    jumpTo(lockY);
  };

  /* ---------- Gesture window ----------
     Momentum is the whole problem: one flick of a trackpad arrives as
     dozens of wheel events over more than a second, and the deltas
     stay well above any sensible threshold for much of it. So a
     gesture is held open by traffic of any size and only closes after
     the wheel has been quiet — one flick deals one card however hard
     it was thrown. */

  var gestureLive = false;
  var gestureTimer = 0;

  var keepGesture = function () {
    if (gestureTimer) clearTimeout(gestureTimer);
    gestureTimer = setTimeout(function () { gestureLive = false; }, GESTURE_GAP);
  };

  var holdGesture = function () {
    gestureLive = true;
    keepGesture();
  };

  /* ---------- Taking and handing back the page ---------- */

  var activate = function (fromTop) {
    var now = Date.now();

    active = true;
    lockY = window.scrollY;

    // Anything still easing the page toward a target past the deck is
    // stopped where it stands — the wheel that set it going is ours
    // now, and its leftover travel is not.
    jumpTo(lockY);

    /* The fling that carried the user in is still running, and native
       momentum can't be cancelled from a handler once it has started.
       A long swipe coasts for well over a second, which is more than
       enough to carry the whole deck past unseen, so the page is put
       back for as long as that tail keeps shoving it. The window
       trails the last shove rather than the arrival; the cap is there
       so a page moving for some other reason can't be held for ever. */
    catchUntil = now + CATCH_QUIET;
    catchCap = now + CATCH_MAX;

    // That same fling is still firing wheel events; hold them off so
    // arriving at the deck doesn't also deal the second card.
    holdGesture();

    /* Arriving from outside the pin starts the deck at the end you came
       in through. Picking it up again without having left resumes where
       it was: anything that briefly knocks the page loose mid-deck used
       to come back as a snap to the first or last card, whichever half
       of the pin the reader happened to be standing in. */
    if (wasOutside) {
      wasOutside = false;
      jumpToCard(fromTop ? 0 : n - 1);
    }

    // Resuming mid-deck skips the deal above, so the parking it would
    // have done has to happen here either way.
    parkForExit();
  };

  /* Leaving is only the letting go. The page is already sitting on the
     boundary being crossed — parkForExit put it there when the end card
     landed — so the gesture that triggered this runs on into the
     document under its own steam, with nothing added to it. */
  var release = function () {
    active = false;
    armed = false;
    gestureLive = false;
  };

  var syncActive = function () {
    var g = geom();
    var y = window.scrollY;

    if (active) {
      if (g.run <= 0) { active = false; return; }

      // Skipped under a modal: that parks the body itself and takes
      // scrollY to zero on the way.
      if (document.body.classList.contains('is-locked')) return;

      /* A link was clicked while the deck was holding the page — from
         the nav, which stays put through the whole pin. That's a
         request to be somewhere else, so the deck lets go rather than
         catching the page on the way past. */
      if (seeking()) {
        release();
        armed = true;
        wasOutside = true;
        return;
      }

      lockY = clamp(lockY, g.pinAt, g.pinAt + g.run);
      if (Math.abs(y - lockY) <= 1) return;

      /* Something is moving the page. While the entry fling's momentum
         is still arriving it goes back — and this is checked before
         whether the page has left the pin at all, because a single
         frame of a long fling clears the whole runway, which is how
         the deck used to be carried past wholesale. */
      var now = Date.now();
      if (hasMomentum && now < catchUntil) {
        jumpTo(lockY);
        catchUntil = Math.min(now + CATCH_QUIET, catchCap);
        return;
      }

      // Past the ends of the pin the page has genuinely got away — an
      // anchor, a scrollbar drag, find-in-page. The deck lets go rather
      // than dragging it back, so nothing can end up trapped here.
      if (y < g.pinAt || y > g.pinAt + g.run) {
        active = false;
        armed = true;
        wasOutside = true;
        return;
      }

      /* Still within the pin, so the stage hasn't moved on screen — the
         scroll shifted underneath a sticky element and nothing the
         reader can see is any different. Taking it as the new resting
         place absorbs a reflow or a stray frame of scroll silently,
         where letting go would drop the deck and deal a fresh card on
         the way back in. */
      lockY = y;
      return;
    }

    if (g.run <= 0 || y < g.pinAt || y > g.pinAt + g.run) {
      armed = true;
      wasOutside = true;
      return;
    }

    // A release parks the scroll on a boundary, which is still inside
    // the pin. The slack keeps that from re-arming the deck before the
    // user has moved away from it.
    if (!armed) {
      if (y > g.pinAt + EDGE && y < g.pinAt + g.run - EDGE) armed = true;
      else return;
    }

    // Passing through on the way to somewhere further down the page.
    // Taking the page over here is what stranded an anchor jump on the
    // cards; a seek that ends inside the pin has already been cleared
    // by the time this runs, so landing on the deck still works.
    if (seeking()) return;

    activate(y - g.pinAt < g.run / 2);
  };

  /* ---------- Input ---------- */

  var onWheel = function (e) {
    if (!active || e.ctrlKey) return; // ctrl+wheel is a zoom, not a scroll

    var d = e.deltaY;
    if (e.deltaMode === 1) d *= 16;                      // lines
    else if (e.deltaMode === 2) d *= window.innerHeight; // pages
    if (!d) return;

    // Every event, however small, keeps the gesture open — that tail is
    // what a momentum flick is made of.
    keepGesture();

    if (gestureLive || Math.abs(d) < WHEEL_MIN) { e.preventDefault(); return; }

    var dir = d > 0 ? 1 : -1;

    // At the far end this event goes unhandled, so the page scrolls on
    // it rather than the user having to push twice to get out.
    if (atEnd(dir)) { release(); return; }

    gestureLive = true;
    e.preventDefault();
    push(dir);
  };

  var touchY = 0;
  var touchDir = 0;
  var touchUsed = false;
  var touching = false;

  var onTouchStart = function (e) {
    if (e.touches.length !== 1) { touching = false; return; }

    touchY = e.touches[0].clientY;
    touchDir = 0;
    touching = true;

    /* Tracked even when the deck isn't holding the page yet, so a drag
       that scrolls into the pin is already in hand when it does. That
       sequence belongs to the scroll that brought the user here
       though, not to the deck: counting it spent means it can still
       freeze the page and still leave through either end, but it
       can't deal a card on arrival. */
    touchUsed = !active;
  };

  var onTouchMove = function (e) {
    if (!active || !touching || !e.touches.length) return;

    var d = touchY - e.touches[0].clientY; // finger up = forward

    /* The direction is settled in the first few pixels, before the
       browser has committed to scrolling. A swipe that leaves the deck
       has to go unhandled from its very first move: cancel any part of
       a touch sequence and the page will not scroll on the rest of it. */
    if (!touchDir) {
      if (Math.abs(d) < 3) return;
      touchDir = d > 0 ? 1 : -1;
      if (atEnd(touchDir)) { touching = false; release(); return; }
    }

    e.preventDefault();
    if (touchUsed || Math.abs(d) < SWIPE_MIN) return;

    // One swipe, one card — the rest of this sequence is swallowed.
    touchUsed = true;
    push(touchDir);
  };

  var onTouchEnd = function () { touching = false; };

  var KEY_DIR = {
    ArrowDown: 1, PageDown: 1, ArrowRight: 1,
    ArrowUp: -1, PageUp: -1, ArrowLeft: -1
  };

  var onKeyDown = function (e) {
    if (!active || document.body.classList.contains('is-locked')) return;
    if (e.altKey || e.ctrlKey || e.metaKey) return;

    var t = e.target;
    if (t && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.nodeName))) return;

    var dir = KEY_DIR[e.key];
    if (!dir && (e.key === ' ' || e.key === 'Spacebar')) dir = e.shiftKey ? -1 : 1;

    // Home, End, Tab and everything else stay with the browser, so the
    // deck can always be left without knowing the trick.
    if (!dir) return;

    if (atEnd(dir)) { release(); return; }
    e.preventDefault();
    push(dir);
  };

  if (live) {
    var framed = false;
    var onScroll = function () {
      if (framed) return;
      framed = true;
      requestAnimationFrame(function () {
        framed = false;
        syncActive();
      });
    };

    var remeasure = function () {
      readMetrics();
      paint();
      syncActive();
    };

    buildPips();
    readMetrics();
    step = 0;
    paint();

    // Flush that opening state, then let the transitions in — see the
    // `is-ready` note in the stylesheet.
    void deck.offsetWidth;
    deck.classList.add('is-ready');
    moveMs = readMoveMs();

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', remeasure);

    /* The wheel and touch handlers cancel their events, so they can't
       be passive. Both hang off the deck rather than the window: the
       lightbox and the intro sit above it, and input meant for those
       must not reach the machine. */
    deck.addEventListener('wheel', onWheel, { passive: false });
    deck.addEventListener('touchstart', onTouchStart, { passive: true });
    deck.addEventListener('touchmove', onTouchMove, { passive: false });
    deck.addEventListener('touchend', onTouchEnd, { passive: true });
    deck.addEventListener('touchcancel', onTouchEnd, { passive: true });
    document.addEventListener('keydown', onKeyDown);

    // Crossing the breakpoint swaps the row for the single card, which
    // needs the card resized and a repaint on the other axis.
    if (singleQuery.addEventListener) singleQuery.addEventListener('change', remeasure);
    else if (singleQuery.addListener) singleQuery.addListener(remeasure);

    // Keyboard users can't scroll a card onto the stage, so tabbing to
    // one hands the deck over and puts that card up. From there the
    // arrow keys walk it, one card per press, like every other input.
    cards.forEach(function (card, i) {
      card.addEventListener('focus', function () {
        if (!card.matches(':focus-visible')) return;

        var g = geom();
        if (g.run <= 0) return;

        if (!active) {
          jumpTo(g.pinAt + g.run / 2);
          lockY = window.scrollY;
          armed = true;
          active = true;
        }
        jumpToCard(i);
      });
    });
  }

  /* ---------- Lightbox: picking a card out of the stack ---------- */

  var lb = document.getElementById('lightbox');

  // Shop posters open in the same lightbox as the deck cards. They carry
  // no step count, so the counter line is dropped for them.
  var posters = Array.prototype.slice.call(document.querySelectorAll('[data-lb]'));

  if (lb && (cards.length || posters.length)) {
    var lbImg = document.getElementById('lbImg');
    var lbCount = document.getElementById('lbCount');
    var lbTitle = document.getElementById('lbTitle');
    var lbDesc = document.getElementById('lbDesc');
    var closeBtn = lb.querySelector('.lightbox__close');
    var source = null;

    var fill = function (card) {
      var img = card.querySelector('img');
      var count = card.dataset.count;
      lbImg.src = img.currentSrc || img.src;
      lbImg.alt = card.dataset.alt || img.alt || '';
      lbCount.innerHTML = count ? count.replace(/ of /, ' <span>of ') + '</span>' : '';
      lbCount.style.display = count ? '' : 'none';
      lbTitle.textContent = card.dataset.title;
      lbDesc.textContent = card.dataset.desc;
    };

    var show = function (card) {
      fill(card);
      lb.hidden = false;
      lockScroll();
      closeBtn.focus();
    };

    var hide = function () {
      lb.hidden = true;
      unlockScroll();
    };

    var canMorph = function () {
      return typeof document.startViewTransition === 'function' && !reduced;
    };

    var open = function (card) {
      source = card;
      var img = card.querySelector('img');

      if (!canMorph()) {
        lb.classList.remove('is-vt');
        show(card);
        return;
      }

      lb.classList.add('is-vt');
      img.style.viewTransitionName = 'poster';

      var vt = document.startViewTransition(function () {
        // The name must move, not duplicate — two elements can't
        // share a view-transition-name in the same state.
        img.style.viewTransitionName = '';
        lbImg.style.viewTransitionName = 'poster';
        show(card);
      });

      vt.finished.catch(function () {}).then(function () {
        lbImg.style.viewTransitionName = '';
      });
    };

    var close = function () {
      var card = source;
      var img = card && card.querySelector('img');
      var restore = function () {
        if (img) img.style.viewTransitionName = '';
        if (card) card.focus();
        source = null;
      };

      if (!canMorph()) {
        hide();
        restore();
        return;
      }

      lbImg.style.viewTransitionName = 'poster';

      var vt = document.startViewTransition(function () {
        lbImg.style.viewTransitionName = '';
        if (img) img.style.viewTransitionName = 'poster';
        hide();
      });

      vt.finished.catch(function () {}).then(restore);
    };

    cards.concat(posters).forEach(function (card) {
      card.addEventListener('click', function () { open(card); });
    });

    // Deck cards are real buttons; the posters are figures given a
    // button role, so they need the keys wired up by hand.
    posters.forEach(function (fig) {
      fig.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(fig); }
      });
    });

    lb.addEventListener('click', function (e) {
      if (e.target.hasAttribute('data-close')) close();
    });

    document.addEventListener('keydown', function (e) {
      if (lb.hidden) return;
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      // Only one control in the dialog, so hold focus on it.
      if (e.key === 'Tab') { e.preventDefault(); closeBtn.focus(); }
    });
  }

  /* ---------- Shop tour ----------
     The hero photo opens the clip full screen. Nothing about the video
     is fetched until then — the poster and the 8.7MB behind it are both
     dead weight for a visitor who never asks for them.

     Playback is left to the native controls once it starts: on a phone
     the system scrubber and the fullscreen button are better than
     anything worth rebuilding here. */
  var tourLb = document.getElementById('tourLb');
  var tourOpen = document.getElementById('tourOpen');

  if (tourLb && tourOpen) {
    var tourVideo = document.getElementById('tourVideo');
    var tourClose = document.getElementById('tourClose');

    var openTour = function () {
      tourLb.hidden = false;
      lockScroll();
      tourClose.focus();

      var started = tourVideo.play();
      // Autoplay can still be refused even off a tap (data saver, low
      // power mode). The dialog stays open with the poster and controls
      // showing, so there is always a way to start it by hand.
      if (started && typeof started.catch === 'function') {
        started.catch(function () {});
      }
    };

    var closeTour = function () {
      tourLb.hidden = true;
      unlockScroll();
      try {
        tourVideo.pause();
        // Back to the poster, so reopening starts the tour rather than
        // resuming a clip the visitor had already walked away from.
        tourVideo.currentTime = 0;
      } catch (e) {}
      tourOpen.focus();
    };

    tourOpen.addEventListener('click', openTour);
    tourClose.addEventListener('click', closeTour);
    tourVideo.addEventListener('ended', closeTour);

    tourLb.addEventListener('click', function (e) {
      if (e.target.hasAttribute('data-tour-close')) closeTour();
    });

    document.addEventListener('keydown', function (e) {
      if (tourLb.hidden) return;
      if (e.key === 'Escape') { e.preventDefault(); closeTour(); }
      // The video's own controls are reachable with the keyboard, so
      // Tab is left alone here — only Escape is claimed.
    });
  }

  /* ---------- Review prompt ----------
     Asks once, after the reader has scrolled clear of the customer
     wall. Everything below this block early-returns under
     prefers-reduced-motion, which is why the prompt is wired up here
     rather than at the end: the ask is content, not an animation, and
     a reduced-motion reader should still get it.

     Kept non-modal on purpose — no scroll lock, no focus trap. The
     step deck above takes the page over while it deals, and anything
     that parks the body has to negotiate with it (see the notes at
     the deck's wheel handler). A card that only paints has nothing to
     negotiate. */

  var rev = document.getElementById('rev');

  if (rev) {
    var REV_KEY = 'kstop-review';
    /* Asked and dismissed, then quiet for three months. Never asking
       again would be wrong: somebody who declined in March may well
       be a regular by June, and that is a fair time to ask once more. */
    var REV_QUIET_MS = 90 * 24 * 60 * 60 * 1000;

    /* Private browsing throws on storage access rather than returning
       null, so every read and write is guarded — same as the intro's
       session flag. A reader whose storage is unavailable gets asked
       each visit, which beats crashing the rest of this file. */
    var revAsked = function () {
      try {
        var t = parseInt(localStorage.getItem(REV_KEY), 10);
        return !!t && Date.now() - t < REV_QUIET_MS;
      } catch (e) { return false; }
    };

    var revRemember = function () {
      try { localStorage.setItem(REV_KEY, String(Date.now())); } catch (e) {}
    };

    if (!revAsked()) {
      var family = document.getElementById('family');

      var revClose = function () {
        if (rev.hidden) return;
        rev.classList.remove('is-in');
        revRemember();
        // Out of the DOM once the fade finishes, so a stray tab stop
        // can't land on an invisible card.
        setTimeout(function () { rev.hidden = true; }, 400);
      };

      var revOpen = function () {
        if (!rev.hidden) return;
        rev.hidden = false;
        // Two frames: one for `hidden` to lift, one for the browser to
        // pick up the starting transform before it is transitioned
        // away. Collapsing this to a single frame drops the slide.
        requestAnimationFrame(function () {
          requestAnimationFrame(function () { rev.classList.add('is-in'); });
        });
      };

      /* Deliberately a scroll check rather than an IntersectionObserver.
         An observer only reports threshold crossings, and the wall can
         be cleared without ever crossing one: jump from the hero to
         #visit through the nav and the section goes from below the
         viewport to above it in a single frame, ratio 0 both sides, no
         callback, no prompt. Reading the rect asks the question that
         was actually meant — is the wall behind us — and answers it the
         same way however the reader got there.

         Under a lightbox or the tour the body is pinned, so sliding a
         card in behind the overlay would only be discovered on close.
         Leaving the listener attached retries on the next scroll once
         the lock lifts. */
      var revCheck = function () {
        if (!family || family.getBoundingClientRect().bottom > 0) return;
        if (document.body.classList.contains('is-locked')) return;
        window.removeEventListener('scroll', revCheck);
        revOpen();
      };

      window.addEventListener('scroll', revCheck, { passive: true });
      // A deep link lands past the wall with no scroll event to follow.
      revCheck();

      rev.addEventListener('click', function (e) {
        var el = e.target;
        while (el && el !== rev) {
          if (el.hasAttribute('data-rev-close')) { revClose(); return; }
          el = el.parentNode;
        }
      });

      // Following the link counts as answered — the tab that opens is
      // the review box itself, and coming back to a repeat of the ask
      // would read as though the visit hadn't registered.
      var revGo = document.getElementById('revGo');
      if (revGo) revGo.addEventListener('click', revClose);

      document.addEventListener('keydown', function (e) {
        if (rev.hidden || e.key !== 'Escape') return;
        /* The lightbox and the tour both claim Escape by calling
           preventDefault before closing, and both are registered above
           this handler, so by the time it runs they have already shut
           and unlocked the body — testing for the lock here would read
           a state that is one line stale and take the same Escape a
           second time, dismissing this card behind the overlay the
           reader meant to close. defaultPrevented is the durable
           signal: somebody in front already answered this key. */
        if (e.defaultPrevented) return;
        revClose();
      });
    }
  }

  /* ---------- Reveal sections as they enter the viewport ---------- */
  if (reduced || !('IntersectionObserver' in window)) return;

  var targets = document.querySelectorAll(
    '.head, .card, .notice, .bento__item, .poster, .pick, .g, .visit__main, .visit__info, .foot-note'
  );

  Array.prototype.forEach.call(targets, function (el) {
    el.classList.add('reveal');
  });

  var io = new IntersectionObserver(
    function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var index = Array.prototype.indexOf.call(
          entry.target.parentNode.children,
          entry.target
        );
        entry.target.style.transitionDelay = Math.min(index, 4) * 70 + 'ms';
        entry.target.classList.add('is-in');
        io.unobserve(entry.target);
      });
    },
    { rootMargin: '0px 0px -12% 0px', threshold: 0.08 }
  );

  Array.prototype.forEach.call(targets, function (el) {
    io.observe(el);
  });
})();
