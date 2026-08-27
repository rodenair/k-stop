/* K-Stop — nav, hero intro, ramyeon build, lightbox, reveals.
   No dependencies. */

(function () {
  'use strict';

  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var clamp = function (v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; };

  /* ---------- Body scroll lock ----------
     Shared by the intro and the lightbox. The body is pinned by CSS
     and offset by the saved position, so the view doesn't move; the
     position is put back when the lock lifts. */

  var lockedY = 0;

  /* Moves the window with no animation. The root carries
     scroll-behavior:smooth, which would otherwise animate jumps that
     have to land instantly. */
  var jumpTo = function (y) {
    var root = document.documentElement;
    var prev = root.style.scrollBehavior;
    root.style.scrollBehavior = 'auto';
    window.scrollTo(0, y);
    root.style.scrollBehavior = prev;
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

  /* Anchor jumps are the browser's job. html carries
     scroll-behavior:smooth for the easing and scroll-padding-top for
     the sticky nav's height, so a plain href="#id" lands correctly
     with no JavaScript involved.

     There used to be a wheel-driven scroller here that called
     preventDefault() on every wheel event and eased the window toward
     a target. It moved the page the same distance a native scroll
     would, but took about half a second to settle, and on a mouse
     that read as the page swimming away from the wheel. Removed. */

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

  /* ---------- Ramyeon build ----------
     The clip plays once when the section comes into view and the step
     list lights up alongside it.

     This used to be scrubbed by scroll: the section was 100svh + 420vh
     tall and its child pinned for the whole run, so getting past it
     meant scrolling four screens while the layout sat still. It read as
     the page being stuck. The clip is five seconds long — letting it
     play is both shorter and easier to follow, and the section is now
     one screen like every other one.

     data-at values are progress through the clip, 0 to 1, so they carry
     over from the scrub untouched. */

  var buildWrap = document.querySelector('.build');
  var video = document.getElementById('buildVideo');
  var steps = buildWrap
    ? Array.prototype.slice.call(buildWrap.querySelectorAll('.build__steps li'))
    : [];

  if (buildWrap && video) {
    var paintSteps = function (p) {
      var nowIndex = -1;
      steps.forEach(function (li, i) {
        var done = p >= parseFloat(li.getAttribute('data-at'));
        li.classList.toggle('is-done', done);
        if (done) nowIndex = i;
      });
      steps.forEach(function (li, i) {
        li.classList.toggle('is-now', i === nowIndex);
      });
    };

    /* No video: the poster frame stays put and every step reads as
       plain copy rather than one of them pretending to be current. */
    var goStatic = function () {
      buildWrap.classList.add('is-static');
      steps.forEach(function (li) {
        li.classList.remove('is-now');
        li.classList.remove('is-done');
      });
    };

    video.addEventListener('error', goStatic);

    if (reduced || !('IntersectionObserver' in window)) {
      goStatic();
    } else {
      video.addEventListener('timeupdate', function () {
        if (video.duration) paintSteps(clamp(video.currentTime / video.duration, 0, 1));
      });
      /* Hold the finished bowl with every step lit rather than snapping
         back to an empty one. */
      video.addEventListener('ended', function () { paintSteps(1); });

      /* The clip is ~1.1MB and sits below the fold, so it is only
         fetched once the section is near. Playing it is a separate,
         tighter trigger — a clip that ran while still off-screen would
         be over before it was seen. */
      var fetcher = new IntersectionObserver(function (entries) {
        if (!entries[0].isIntersecting) return;
        video.preload = 'auto';
        video.load();
        fetcher.disconnect();
      }, { rootMargin: '150% 0px 150% 0px' });
      fetcher.observe(buildWrap);

      var player = new IntersectionObserver(function (entries) {
        if (!entries[0].isIntersecting) return;
        player.disconnect();
        /* Muted + playsinline, so autoplay is allowed everywhere
           including iOS. If a browser refuses anyway, the poster frame
           is a perfectly good still. */
        var playing = video.play();
        if (playing && playing.catch) playing.catch(function () {});
      }, { threshold: 0.4 });
      player.observe(video);
    }
  }

  /* ---------- Lightbox: a poster at full size ----------
     The step cards are small in the grid and the printed lettering on
     them is not meant to be read there. Tapping one opens the poster
     undistorted, with the step's title and description alongside. */

  var lb = document.getElementById('lightbox');

  /* The step cards carry their copy in data attributes rather than a
     table in here, so the markup stays the one place a step is
     edited. */
  var cards = Array.prototype.slice.call(document.querySelectorAll('.fcard'));

  // Shop posters open in the same lightbox as the step cards. They carry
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

    // Step cards are real buttons; the posters are figures given a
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
     reader goes on scrolling underneath it and answers whenever they
     like, or never. A card that only paints has nothing to take from
     them. */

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
    '.head, .card, .steps li, .notice, .bento__item, .poster, .pick, .plist, .g, .visit__main, .visit__info, .foot-note'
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
