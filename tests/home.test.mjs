import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const code = fs.readFileSync(new URL('../home.js', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');

// Runs home.js in a fresh realm, as index.html does before every other script. The window says 812 points
// where the page is laid out 874 high, as iOS does behind the clock. standalone: undefined = not iOS.
function loadHome({ standalone, framed = false } = {}) {
  const listeners = {}, scrolls = [], timers = [], added = [];
  const body = { clientWidth: 402, clientHeight: 874 };
  const on = (type, run) => { (listeners[type] ||= []).push(run); };
  const sandbox = {
    time: 0,
    innerWidth: 402,
    innerHeight: 812,
    scrollX: 0,
    scrollY: 0,
    navigator: standalone === undefined ? {} : { standalone },
    matchMedia: () => ({ matches: false }),
    addEventListener: on,
    dispatchEvent: e => (listeners[e.type] || []).forEach(run => run(e)),
    scrollTo: (x, y) => { scrolls.push(y); sandbox.scrollY = y; },
    setTimeout: (run, ms) => timers.push({ run, at: sandbox.time + ms }),
    clearTimeout: () => {},
    Event: class { constructor(type) { this.type = type; } },
    ResizeObserver: class { constructor(run) { sandbox.laidOut = run; } observe() {} },
    document: { body, hidden: false, addEventListener: on, documentElement: { style: {}, classList: { add: name => added.push(name) } } },
  };
  sandbox.window = sandbox;
  sandbox.parent = framed ? {} : sandbox;
  vm.runInNewContext(code, sandbox);
  const runTimers = () => {
    while (timers.length) {
      timers.sort((a, b) => a.at - b.at);
      const next = timers.shift();
      sandbox.time = next.at;
      next.run();
    }
  };
  return { win: sandbox, body, listeners, scrolls, added, runTimers };
}

test('home.js changes nothing in a browser tab, in a frame and off iOS', () => {
  for (const where of [{ standalone: false }, { standalone: true, framed: true }, {}]) {
    const { win, listeners, added, scrolls, runTimers } = loadHome(where);
    runTimers();
    assert.equal(win.innerHeight, 812);
    assert.deepEqual([Object.keys(listeners), added, scrolls], [[], [], []]);
  }
});

test('from the Home Screen: the size is the one the page is laid out with, and a later layout is announced', () => {
  const { win, body, added } = loadHome({ standalone: true });
  assert.deepEqual(added, ['home']);
  assert.equal(win.innerHeight, 874, 'not the 812 that iOS says');

  const heard = [];
  win.addEventListener('resize', () => heard.push([win.innerWidth, win.innerHeight]));
  win.laidOut(); // nothing changed
  Object.assign(body, { clientWidth: 874, clientHeight: 402 });
  win.laidOut();
  assert.deepEqual(heard, [[874, 402]]);
});

test('from the Home Screen: a page left moved after a turn is put back at the next touch', () => {
  const { win, scrolls, runTimers } = loadHome({ standalone: true });
  runTimers();
  scrolls.length = 0;

  win.dispatchEvent({ type: 'touchstart' });
  assert.deepEqual(scrolls, [], 'a page in its place is left alone');

  win.scrollY = 62;
  win.dispatchEvent({ type: 'touchstart' });
  runTimers();
  assert.deepEqual(scrolls, [1, 0]);
  assert.equal(win.scrollY, 0);
});

test('from the Home Screen: scroll events during a turn do not use up the nudges that come after it', () => {
  const { win, runTimers } = loadHome({ standalone: true });
  runTimers();

  const turned = win.time, put = win.scrollTo;
  win.scrollTo = (x, y) => { put(x, y); if (win.time < turned + 1000) win.scrollY = 62; }; // iOS lets go only after a second
  win.scrollY = 62;
  win.dispatchEvent({ type: 'orientationchange' });
  for (let i = 0; i < 20; i++) win.dispatchEvent({ type: 'scroll' });
  runTimers();
  assert.equal(win.scrollY, 0);
});

test('index.html puts the picture behind the clock and makes the page taller than the window there', () => {
  assert.ok(html.includes('<meta name="apple-mobile-web-app-capable" content="yes">'));
  assert.ok(html.includes('<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">'));
  assert.match(html, /html\.home \{[^}]*min-height: min\(100lvh, 100% \+ var\(--safe-top\)\)/);
});
