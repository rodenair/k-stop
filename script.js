/* K-Stop — nav, scroll-dealt step deck, lightbox, reveals.
   No dependencies. */

(function () {
  'use strict';

  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var clamp = function (v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; };
  var lerp = function (a, b, t) { return a + (b - a) * t; };
  var easeOut = function (t) { return 1 - Math.pow(1 - t, 3); };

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
      document.body.classList.remove('is-locked');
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
    } else {
      document.body.classList.add('is-locked');
      window.scrollTo(0, 0);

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
  var video = document.getElementById('buildVideo');
  var steps = buildWrap
    ? Array.prototype.slice.call(buildWrap.querySelectorAll('.build__steps li'))
    : [];

  if (buildWrap && video) {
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
      var total = buildWrap.offsetHeight - window.innerHeight;
      var p = total > 0
        ? clamp(-buildWrap.getBoundingClientRect().top / total, 0, 1)
        : 0;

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
     Scroll progress across the pinned section deals each card into
     a horizontal fan. Card 1 sits centred at progress 0; the fan
     re-centres on the dealt subset as the rest arrive, so the group
     always stays in the middle of the stage. */

  var deck = document.getElementById('deck');
  var cards = deck ? Array.prototype.slice.call(deck.querySelectorAll('.fcard')) : [];
  var caption = document.getElementById('deckCaption');
  var ruler = document.getElementById('deckRuler');

  var GAP = 0.18;   // progress between one card landing and the next starting
  var DUR = 0.28;   // progress a single card takes to land
  var live = false;

  if (deck && cards.length && !reduced) {
    live = true;
    deck.classList.add('is-live');
  }

  var n = cards.length;
  var mid = (n - 1) / 2;
  var spread = 60;
  var enterX = 600;
  var activeIndex = -1;

  var readMetrics = function () {
    // The ruler is sized by the same custom property as the fan, so
    // this reads the resolved px value rather than duplicating the
    // clamp() from the stylesheet.
    if (ruler) {
      var w = ruler.getBoundingClientRect().width;
      if (w > 0) spread = w;
    }
    enterX = Math.max(320, window.innerWidth * 0.6);
  };

  var startOf = function (i) { return i === 0 ? 0 : (i - 1) * GAP; };

  var setCaption = function (i) {
    if (!caption || i === activeIndex || !cards[i]) return;
    activeIndex = i;
    var c = cards[i];
    caption.querySelector('.deck__count').innerHTML =
      c.dataset.count.replace(/ of /, ' <span>of ') + '</span>';
    caption.querySelector('h3').textContent = c.dataset.title;
    caption.querySelector('.deck__desc').textContent = c.dataset.desc;
  };

  var render = function () {
    if (!live) return;

    var total = deck.offsetHeight - window.innerHeight;
    var p = total > 0 ? clamp(-deck.getBoundingClientRect().top / total, 0, 1) : 0;

    // How many cards have been dealt, fractionally.
    var dealt = 1;
    var eased = [];
    var top = 0;

    for (var i = 0; i < n; i++) {
      var t = i === 0 ? 1 : clamp((p - startOf(i)) / DUR, 0, 1);
      eased[i] = easeOut(t);
      if (i > 0) dealt += eased[i];
      if (eased[i] > 0.5) top = i;
    }

    // Keep the dealt subset centred on the stage.
    var shift = (mid - (dealt - 1) / 2) * spread;

    for (var j = 0; j < n; j++) {
      var e = eased[j];
      var restX = (j - mid) * spread + shift;
      var restRot = (j - mid) * 3.5;
      var restY = Math.abs(j - mid) * 9;
      var card = cards[j];

      card.style.setProperty('--tx', lerp(restX + enterX, restX, e).toFixed(2));
      card.style.setProperty('--ty', lerp(restY - 40, restY, e).toFixed(2));
      card.style.setProperty('--rot', lerp(-14, restRot, e).toFixed(2));
      card.style.setProperty('--sc', lerp(0.82, 1, e).toFixed(3));
      card.style.setProperty('--op', clamp(e * 1.8, 0, 1).toFixed(3));
    }

    setCaption(top);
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

    readMetrics();
    render();

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', function () {
      readMetrics();
      render();
    });

    // Keyboard users can't scroll a card into the fan, so tabbing to
    // one moves the page to the point where it has landed.
    cards.forEach(function (card, i) {
      card.addEventListener('focus', function () {
        if (!card.matches(':focus-visible')) return;

        var totalRun = deck.offsetHeight - window.innerHeight;
        if (totalRun <= 0) return;

        var needed = i === 0 ? 0 : startOf(i) + DUR;
        var target = deck.offsetTop + needed * totalRun;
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
      document.body.classList.add('is-locked');
      closeBtn.focus();
    };

    var hide = function () {
      lb.hidden = true;
      document.body.classList.remove('is-locked');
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
