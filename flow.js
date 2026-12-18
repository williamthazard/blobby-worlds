// ============================================================
// flow.js - Game flow: the one read-only status object (GDD game-flow.md, Rule 1).
// Classic script: defines the global Flow. Holds the session state (phase, starting,
// dead, paused, endingCard, contextLost) and the derived loading flag. Only Flow's own
// setters change them. No three.js, renderer, lights, shadows, fog, materials, audio or DOM.
// ============================================================

const Flow = (() => {
  'use strict';

  // Game flow Rule 1: the three phases, exactly.
  const PHASES = ['Booting', 'Title', 'Playing'];

  let phase = 'Booting';
  let starting = false;
  let deadLocal = false; // used only until bindDead; afterwards the physics flag is the truth
  let deadObj = null;
  let paused = false;
  let endingCard = false;
  let contextLost = false;
  let coverEl = null; // the loading cover; looked up by the caller, never here

  // Read-only: getters only, frozen, so assignment throws in strict mode and adding a property throws too.
  const status = Object.freeze({
    get phase() { return phase; },
    get starting() { return starting; },
    get dead() { return deadObj ? !!deadObj.dead : deadLocal; },
    get paused() { return paused; },
    get endingCard() { return endingCard; },
    get contextLost() { return contextLost; },
    // Derived: true exactly while the loading cover shows the booting class.
    get loading() { return !!coverEl && coverEl.classList.contains('booting'); },
  });

  /** Points `dead` at the physics state object (P in physics.js), which stays the owner of the flag. */
  function bindDead(obj) {
    deadObj = obj;
  }

  /** Points `loading` at the loading cover element; no cover bound means loading reads false. */
  function bindLoadingCover(el) {
    coverEl = el || null;
  }

  /** Sets the phase. Throws RangeError on any name other than Booting, Title or Playing. */
  function setPhase(name) {
    if (!PHASES.includes(name)) throw new RangeError(`unknown phase "${name}"`);
    phase = name;
  }

  /** Sets Rule 4's one-shot `starting` latch (stored as a boolean). */
  function setStarting(v) { starting = !!v; }

  /** Writes the physics flag once bound (Rule 1: dead is P.dead); before that it keeps the value locally. */
  function setDead(v) {
    if (deadObj) deadObj.dead = !!v;
    else deadLocal = !!v;
  }

  /** Sets the `paused` overlay flag (stored as a boolean); game.js's setPaused owns the screen and sound. */
  function setPaused(v) { paused = !!v; }

  /** Sets the `endingCard` overlay flag (stored as a boolean) while the ending card is up. */
  function setEndingCard(v) { endingCard = !!v; }

  /** Sets the `contextLost` overlay flag (stored as a boolean) while the graphics context is lost. */
  function setContextLost(v) { contextLost = !!v; }

  // Frozen too, so no script can swap Flow.status or a setter for another (Rule 1: nothing changes it by accident).
  return Object.freeze({
    status,
    bindDead,
    bindLoadingCover,
    setPhase,
    setStarting,
    setDead,
    setPaused,
    setEndingCard,
    setContextLost,
  });
})();
