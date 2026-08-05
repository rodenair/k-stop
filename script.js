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

    // The root carries scroll-behavior:smooth for touch devices, which
    // would animate this restore instead of putting the page straight
    // back where it was.
    var root = document.documentElement;
    var prev = root.style.scrollBehavior;
    root.style.scrollBehavior = 'auto';
    window.scrollTo(0, lockedY);
    root.style.scrollBehavior = prev;
  };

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

    var maxScroll = function () {
      return Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    };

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

    window.addEventListener('wheel', function (e) {
      if (locked() || e.ctrlKey) return;  // ctrl+wheel is zoom — leave it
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

    // Anchor links, eased through the same pipe.
    document.addEventListener('click', function (e) {
      var link = e.target.closest && e.target.closest('a[href^="#"]');
      if (!link) return;

      var id = link.getAttribute('href');
      if (id === '#' || id.length < 2) return;

      var dest = document.querySelector(id);
      if (!dest) return;

      e.preventDefault();
      var pad = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
      sTarget = clamp(window.scrollY + dest.getBoundingClientRect().top - pad, 0, maxScroll());
      kick();
    });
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
     The pin is divided into one band of scroll per card. Crossing a
     band boundary deals the next card; nothing is ever caught
     half-dealt, so a card is either fully on the stage or fully off
     it. CSS transitions carry the move between the two states.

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

  // How far past a boundary the scroll has to travel before the deal
  // commits, as a fraction of one band. Without it a card flickers in
  // and out while the user rests right on a boundary.
  var HYST = 0.2;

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

  var render = function (force) {
    if (!live) return;

    // Which band the scroll is sitting in, as a real number: 0 while
    // only card 1 is out, n at the far end of the pin.
    var raw = pinProgress(deck, deckSticky) * n;
    var nominal = clamp(Math.floor(raw), 0, n - 1);

    if (nominal > step && raw >= nominal + HYST) step = nominal;
    else if (nominal < step && raw <= nominal + 1 - HYST) step = nominal;
    else if (!force) return;

    if (step < 0) step = nominal;
    paint();
  };

  if (live) {
    var queued = false;
    var onScroll = function () {
      if (queued) return;
      queued = true;
      requestAnimationFrame(function () {
        queued = false;
        render();
      });
    };

    var remeasure = function () {
      readMetrics();
      render(true);
    };

    buildPips();
    remeasure();

    // Flush that opening state, then let the transitions in — see the
    // `is-ready` note in the stylesheet.
    void deck.offsetWidth;
    deck.classList.add('is-ready');

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', remeasure);

    // Crossing the breakpoint swaps the row for the single card, which
    // needs the card resized and a repaint on the other axis.
    if (singleQuery.addEventListener) singleQuery.addEventListener('change', remeasure);
    else if (singleQuery.addListener) singleQuery.addListener(remeasure);

    // Keyboard users can't scroll a card onto the stage, so tabbing to
    // one moves the page into the middle of that card's band.
    cards.forEach(function (card, i) {
      card.addEventListener('focus', function () {
        if (!card.matches(':focus-visible')) return;

        var stickyTop = parseFloat(getComputedStyle(deckSticky).top) || 0;
        var totalRun = deck.offsetHeight - deckSticky.offsetHeight - stickyTop;
        if (totalRun <= 0) return;

        // Where the deck starts pinning, in document coordinates.
        var pinAt = deck.getBoundingClientRect().top + window.scrollY - stickyTop;
        var target = pinAt + ((i + 0.5) / n) * totalRun;
        if (Math.abs(window.scrollY - target) > 8) window.scrollTo({ top: target });
      });
    });
  }

  /* ---------- Lightbox: picking a card out of the stack ---------- */

  var lb = document.getElementById('lightbox');

  if (lb && cards.length) {
    var lbImg = document.getElementById('lbImg');
    var lbCount = document.getElementById('lbCount');
    var lbTitle = document.getElementById('lbTitle');
    var lbDesc = document.getElementById('lbDesc');
    var closeBtn = lb.querySelector('.lightbox__close');
    var source = null;

    var fill = function (card) {
      var img = card.querySelector('img');
      lbImg.src = img.currentSrc || img.src;
      lbImg.alt = card.dataset.alt || '';
      lbCount.innerHTML = card.dataset.count.replace(/ of /, ' <span>of ') + '</span>';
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

    cards.forEach(function (card) {
      card.addEventListener('click', function () { open(card); });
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

  /* ---------- Reveal sections as they enter the viewport ---------- */
  if (reduced || !('IntersectionObserver' in window)) return;

  var targets = document.querySelectorAll(
    '.head, .card, .notice, .bento__item, .pick, .g, .visit__main, .visit__info, .foot-note'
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
