import fs from 'node:fs';
import vm from 'node:vm';

/**
 * Test harness for the World transitions & carried state Logic criteria
 * (design/gdd/world-transitions-carried-state.md, "Test harness for the Logic criteria").
 * Story 018 provides only the script loader; later stories extend it (mock renderer, clock, World...).
 * Not a test file (no ".test." in the name).
 */

/**
 * Loads transitions.js into a fresh vm realm with a fake Physics global and a console spy.
 * Each call returns an independent instance, so no test depends on another's state.
 * Objects made inside the realm are not deepEqual to test-realm objects: compare via JSON.
 * @param {{maxHp?: number, airMax?: number}} [opts] fake Physics maxima (defaults 12 and 25)
 * @returns {{Transitions: object, warnings: string[][], maxHp: number, airMax: number}}
 *   `warnings` holds the arguments of every console.warn call.
 */
export function loadTransitions(opts) {
  const o = opts || {};
  const maxHp = o.maxHp === undefined ? 12 : o.maxHp;
  const airMax = o.airMax === undefined ? 25 : o.airMax;
  const warnings = [];
  const sandbox = {
    Physics: { P: { maxHp }, AIR_MAX: airMax },
    console: { warn: (...args) => { warnings.push(args); }, log() {}, error() {} },
  };
  const code = fs.readFileSync(new URL('../../transitions.js', import.meta.url), 'utf8');
  vm.runInNewContext(code + '\nthis.__T = Transitions;', sandbox);
  return { Transitions: sandbox.__T, warnings, maxHp, airMax };
}

/** Plain-data copy of a value, so it can be compared with test-realm objects. */
export function plain(x) { return JSON.parse(JSON.stringify(x)); }
