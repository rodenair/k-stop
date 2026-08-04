/* K-Stop — nav, scroll-dealt step deck, lightbox, reveals.
   No dependencies. */

(function () {
  'use strict';

  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var clamp = function (v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; };
  var lerp = function (a, b, t) { return a + (b - a) * t; };
  var easeOut = function (t) { return 1 - Math.pow(1 - t, 3); };

  /* ---------- Mobile nav ---------- */
  var toggle = document.getElementById('navToggle');
  var links = document.getElementById('navLinks');

  if (toggle && links) {
    var setMenu = function (open) {
      links.classList.toggle('is-open', open);
      toggle.setAttribute('aria-expanded', String(open));
    };

    toggle.addEventListener('click', function () {
      setMenu(!links.classList.contains('is-open'));
    });

    links.addEventListener('click', function (e) {
      if (e.target.closest('a')) setMenu(false);
    });

    // A drop-down with no way out but the burger is a trap on a
    // phone — tapping the page or pressing Escape closes it too.
    document.addEventListener('pointerdown', function (e) {
      if (!links.classList.contains('is-open')) return;
      if (links.contains(e.target) || toggle.contains(e.target)) return;
      setMenu(false);
    });

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || !links.classList.contains('is-open')) return;
      setMenu(false);
      toggle.focus();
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

  /* ---------- Step deck ----------
     Scroll progress across the pinned section deals each card into
     a horizontal fan. Card 1 sits centred at progress 0; the fan
     re-centres on the dealt subset as the rest arrive, so the group
     always stays in the middle of the stage. */

  var deck = document.getElementById('deck');
  var cards = deck ? Array.prototype.slice.call(deck.querySelectorAll('.fcard')) : [];
  var caption = document.getElementById('deckCaption');
  var ruler = document.getElementById('deckRuler');
  var zoomBtn = document.getElementById('deckZoom');

  var GAP = 0.18;   // progress between one card landing and the next starting
  var DUR = 0.28;   // progress a single card takes to land
  var live = false;

  // A pinned stage needs room for the fan, a caption and a control.
  // Below this — landscape phones, mostly — it can't fit, so the deck
  // stays the plain grid where all six steps are readable at once.
  var tallEnough = window.matchMedia('(min-height: 560px)');
  var canDeal = deck && cards.length > 0 && !reduced;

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
    // The button's visible label stays put; only the announced one
    // tracks the step, so the caption's live region isn't doubled up.
    if (zoomBtn) zoomBtn.setAttribute('aria-label', 'Zoom ' + c.dataset.count.toLowerCase() + ' — ' + c.dataset.title);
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

  if (canDeal) {
    var queued = false;
    var onScroll = function () {
      if (queued) return;
      queued = true;
      requestAnimationFrame(function () {
        queued = false;
        render();
      });
    };

    var sync = function () {
      var want = tallEnough.matches;
      if (want !== live) {
        live = want;
        deck.classList.toggle('is-live', live);
        activeIndex = -1;
      }
      if (!live) return;
      readMetrics();
      setCaption(0);
      render();
    };

    sync();

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', sync);
    // Rotating a phone changes which mode fits.
    if (tallEnough.addEventListener) tallEnough.addEventListener('change', sync);
    else if (tallEnough.addListener) tallEnough.addListener(sync);

    // Keyboard users can't scroll a card into the fan, so tabbing to
    // one moves the page to the point where it has landed.
    cards.forEach(function (card, i) {
      card.addEventListener('focus', function () {
        if (!live || !card.matches(':focus-visible')) return;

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
    var source = null;      // the card whose poster is on screen
    var opener = null;      // what the user actually activated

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

    var open = function (card, from) {
      source = card;
      opener = from || card;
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
      var back = opener;
      var img = card && card.querySelector('img');
      var restore = function () {
        if (img) img.style.viewTransitionName = '';
        // Back to what was activated — returning focus to a card that
        // is buried in the fan would scroll the deck out from under you.
        if (back) back.focus();
        source = null;
        opener = null;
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

    // Touch route into the same lightbox: the fanned cards are mostly
    // buried, so this opens whichever step the caption is describing.
    if (zoomBtn) {
      zoomBtn.addEventListener('click', function () {
        open(cards[activeIndex] || cards[0], zoomBtn);
      });
    }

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
