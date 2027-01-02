// ============================================================
// home.js - Only for the game opened from its icon on the Home Screen of an iPhone or iPad.
// In a browser tab, in a frame and on every other computer it stops at once and changes nothing.
// Classic script: defines no global. Loaded first, so that the size is right when world.js reads it.
//
// index.html puts the picture up behind the clock (apple-mobile-web-app-status-bar-style). iOS reads
// that only when the icon is added. With it, iOS has two faults, and this file works around both:
// 1. The window is one status bar too short, with a dark strip at the bottom, as long as the page is not
//    taller than the window. The class `home` (index.html) makes the page taller. innerWidth and
//    innerHeight can still be wrong, so here they tell the size of the page as it is laid out.
// 2. After the phone was turned, the page can stay moved by the height of the status bar: it is drawn
//    in its place, but touches land beside the buttons. Scrolling one point and back ends that.
// ============================================================
(() => {
  'use strict';
  const nav = window.navigator;
  if (window.parent !== window || !('standalone' in nav)) return;
  if (!nav.standalone && !window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches) return;

  const root = document.documentElement, body = document.body;
  root.classList.add('home');

  // ---- Size ----
  let width = body.clientWidth || window.innerWidth;
  let height = body.clientHeight || window.innerHeight;
  /** Reads the laid-out size; true when it changed. */
  const measure = () => {
    const w = body.clientWidth || width, h = body.clientHeight || height;
    if (w === width && h === height) return false;
    width = w;
    height = h;
    return true;
  };
  Object.defineProperty(window, 'innerWidth', { configurable: true, get: () => width });
  Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => height });
  // iOS can lay the page out anew without a resize event, or after it
  if (window.ResizeObserver) new ResizeObserver(() => { if (measure()) window.dispatchEvent(new Event('resize')); }).observe(body);

  // ---- Touches ----
  const SETTLE_MS = [80, 450, 1300]; // iOS needs up to a second after a turn
  let timers = [];
  let left = 0; // nudges that scroll events may still cause until the next turn or return, so that iOS cannot keep it going by answering each one
  let busy = false;
  let wide = width > height;

  /** The page never scrolls, so any number here that is not 0 is fault 2. */
  const moved = () => {
    const v = window.visualViewport;
    return Math.abs(window.scrollX) + Math.abs(window.scrollY) > 0.5 ||
      !!v && v.scale < 1.01 && Math.abs(v.offsetLeft) + Math.abs(v.offsetTop) > 0.5;
  };
  const nudge = () => {
    if (busy) return;
    busy = true;
    root.style.minHeight = 'calc(100% + var(--safe-top) + 4px)'; // a page as tall as the window cannot scroll
    void root.scrollHeight;
    window.scrollTo(0, 1);
    setTimeout(() => {
      window.scrollTo(0, 0);
      root.style.minHeight = '';
      busy = false;
    }, 50);
  };
  const spend = () => { if (left > 0) { left--; nudge(); } };
  /** Also when the numbers look right: nobody knows whether they always show the fault. */
  const fresh = () => {
    left = 6;
    timers.forEach(clearTimeout);
    timers = SETTLE_MS.map(ms => setTimeout(nudge, ms)); // not counted: scroll events must not use these up
  };
  const check = () => { if (!busy && moved()) setTimeout(() => { if (moved()) spend(); }, 120); };

  window.addEventListener('resize', () => {
    measure();
    if (width > height !== wide) {
      wide = !wide;
      fresh();
    }
  }, { capture: true }); // before world.js reads the size
  window.addEventListener('orientationchange', fresh);
  window.addEventListener('pageshow', fresh);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) fresh(); });
  window.addEventListener('scroll', check, { passive: true });
  if (window.visualViewport) window.visualViewport.addEventListener('scroll', check, { passive: true });
  window.addEventListener('touchstart', () => { if (moved()) nudge(); }, { capture: true, passive: true });
  fresh();
})();
