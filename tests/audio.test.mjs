import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function loadAudio(mockCtx) {
  const code = fs.readFileSync(new URL('../audio.js', import.meta.url), 'utf8');
  const sandbox = {
    window: mockCtx ? { AudioContext: function () { return mockCtx; } } : {},
    setInterval: () => 0,
    setTimeout: () => 1,
    clearTimeout: () => {},
    Math,
  };
  vm.runInNewContext(code + '\nthis.__Sound = Sound;', sandbox);
  return sandbox.__Sound;
}

function makeMockAudioContext() {
  const calls = [];
  const makeParam = () => ({
    value: 0,
    setValueAtTime: () => {},
    linearRampToValueAtTime: () => {},
    exponentialRampToValueAtTime: () => {},
    setTargetAtTime: () => {},
  });
  return {
    calls,
    currentTime: 1.0,
    sampleRate: 44100,
    destination: { id: 'dest' },
    resume: () => {},
    createGain: () => ({ gain: makeParam(), connect: () => {} }),
    createBiquadFilter: () => {
      const f = { type: 'lowpass', frequency: makeParam(), Q: makeParam(), connect: () => {} };
      calls.push(['filter', f]);
      return f;
    },
    createOscillator: () => {
      const o = { type: 'sine', frequency: makeParam(), detune: makeParam(), connect: () => {}, start: () => {}, stop: () => {} };
      calls.push(['osc', o]);
      return o;
    },
    createBuffer: (ch, len, sr) => {
      const data = new Float32Array(len);
      calls.push(['buffer', len]);
      return { numberOfChannels: ch, length: len, sampleRate: sr, getChannelData: () => data };
    },
    createBufferSource: () => {
      const s = { buffer: null, connect: () => {}, start: () => {}, stop: () => {} };
      calls.push(['noise', s]);
      return s;
    },
  };
}

test('Sound exposes step, land, splash, roll, lockOn and reuses noise buffer', () => {
  const ctx = makeMockAudioContext();
  const Sound = loadAudio(ctx);
  // Safe before start()
  assert.doesNotThrow(() => {
    Sound.step('grass');
    Sound.land(0.7);
    Sound.splash(0.8);
    Sound.roll();
    Sound.jump();
    Sound.swing(1);
    Sound.hitImpact(true);
    Sound.slam();
    Sound.hurt();
    Sound.heartPickup();
    Sound.death();
    Sound.respawn();
    Sound.lockOn(true);
  });

  Sound.start();
  const before = ctx.calls.length;
  Sound.step('grass');
  Sound.step('stone');
  Sound.step('sand');
  Sound.step('snow');
  Sound.step('water');
  Sound.land(0.8);
  Sound.splash(0.9);
  Sound.roll();
  Sound.jump();
  Sound.swing(1);
  Sound.swing(3);
  Sound.hitImpact(true);
  Sound.slam();
  Sound.hurt();
  Sound.heartPickup();
  Sound.death();
  Sound.respawn();
  Sound.lockOn(true);
  Sound.lockOn(false);

  const added = ctx.calls.slice(before);
  const bufferCreates = added.filter(([k]) => k === 'buffer').length;
  const noisePlays = added.filter(([k]) => k === 'noise').length;
  const oscPlays = added.filter(([k]) => k === 'osc').length;

  assert.equal(bufferCreates, 1, 'noise buffer should be created once and cached');
  assert.ok(noisePlays >= 7, 'step/land/splash/roll should trigger filtered noise');
  assert.ok(oscPlays >= 4, 'lockOn and land should trigger tonal oscillators');
});

test('Sound provides 7 distinct generative regional soundtracks & soundscapes strictly on-key (C-D-E-F-G-A-B)', () => {
  const ctx = makeMockAudioContext();
  const Sound = loadAudio(ctx);
  Sound.start();

  const regionIds = [
    'sanctuary', 'sunlitRuins', 'whisperingForest',
    'twilightCoast', 'canyonOasis', 'frostpeak', 'sunkenCity',
  ];
  // Diatonic C-major / relative-mode pitch classes: C=0, D=2, E=4, F=5, G=7, A=9, B=11
  const allowedPitchClasses = new Set([0, 2, 4, 5, 7, 9, 11]);
  const modesSeen = new Set();
  const ambientsSeen = new Set();
  const timbresSeen = new Set();
  const groovesSeen = new Set();
  const temposSeen = new Set();

  for (const id of regionIds) {
    assert.equal(Sound.setRegion(id), id);
    assert.equal(Sound.getRegion(), id);
    const theme = Sound.getRegionTheme(id);
    assert.ok(theme && theme.chords.length === 4 && theme.scale.length >= 7, `${id} must define 4 chords and >=7 scale notes`);
    assert.ok(Array.isArray(theme.motif) && theme.motif.length >= 16, `${id} must define a distinct composed melodic motif`);
    assert.ok(Array.isArray(theme.entryMotif) && theme.entryMotif.length >= 3, `${id} must define a region-entry stinger motif`);
    modesSeen.add(theme.mode);
    ambientsSeen.add(theme.ambient);
    timbresSeen.add(theme.melodyTimbre);
    groovesSeen.add(theme.groove);
    temposSeen.add(theme.stepMs);

    // Every chord tone, bass note, and melody scale note must stay strictly on-key with C-major SFX!
    const allFreqs = [...theme.chords.flat(), ...theme.bass, ...theme.scale];
    for (const f of allFreqs) {
      const midi = Math.round(69 + 12 * Math.log2(f / 440));
      const pc = ((midi % 12) + 12) % 12;
      assert.ok(
        allowedPitchClasses.has(pc),
        `Region ${id} note ${f}Hz (pitch class ${pc}) clashes outside C-D-E-F-G-A-B harmonic family!`
      );
    }

    // Play chord, groove beat steps, and ambient soundscape cue without throwing
    const before = ctx.calls.length;
    Sound.playChord();
    for (let s = 0; s < 8; s++) Sound.playBeatStep();
    Sound.playAmbientCue();
    assert.ok(ctx.calls.length > before, `Region ${id} must synthesize audio nodes for chord, beat groove & ambient cue`);
  }

  assert.equal(modesSeen.size, 7, 'Each of the 7 regions should have a distinct musical mode/voicing');
  assert.equal(ambientsSeen.size, 7, 'Each of the 7 regions should have a distinct ambient soundscape');
  assert.equal(timbresSeen.size, 7, 'Each of the 7 regions should have a distinct lead instrument timbre');
  assert.equal(groovesSeen.size, 7, 'Each of the 7 regions should have a distinct rhythmic accompaniment groove');
  assert.equal(temposSeen.size, 7, 'Each of the 7 regions should have a distinct tempo/step pacing');
  assert.equal(Sound.setRegion('unknownRegion'), 'sanctuary', 'Unknown regions gracefully fall back to sanctuary');

  // Verify every pitched SFX bling note stays strictly on-key (C-D-E-F-G-A-B) across all regions!
  const sfxFreqs = [];
  const origBling = Sound.bling.bind(Sound);
  Sound.bling = (freq, ...rest) => { sfxFreqs.push(freq); return origBling(freq, ...rest); };
  [1, 2, 3, 'fan', 'comet', 'nova'].forEach(v => Sound.shoot(v));
  [1, 2, 3, 'roll', 'dashCut', 'sprint', 'dashWhirl'].forEach(s => Sound.swing(s));
  Sound.sparkle();
  Sound.chime();
  Sound.fanfare();
  Sound.hitImpact(false);
  Sound.hitImpact(true);
  Sound.slam();
  Sound.heartPickup();
  Sound.death();
  Sound.respawn();
  Sound.lockOn(true);
  Sound.lockOn(false);
  assert.ok(sfxFreqs.length >= 30, 'Should verify all tonal SFX notes');
  for (const f of sfxFreqs) {
    const midi = Math.round(69 + 12 * Math.log2(f / 440));
    const pc = ((midi % 12) + 12) % 12;
    assert.ok(
      allowedPitchClasses.has(pc),
      `SFX note ${f}Hz (pitch class ${pc}) clashes outside C-D-E-F-G-A-B harmonic family!`
    );
  }
});

test('Martial bo-staff swing() produces Doppler bandpass sweeps and hitImpact() layers hardwood crack strictly on-key', () => {
  const ctx = makeMockAudioContext();
  const filterSweeps = [];
  const oscFreqs = [];
  const origFilter = ctx.createBiquadFilter;
  ctx.createBiquadFilter = () => {
    const f = origFilter();
    const origRamp = f.frequency.exponentialRampToValueAtTime;
    f.frequency.exponentialRampToValueAtTime = (val, t) => {
      filterSweeps.push(val);
      return origRamp(val, t);
    };
    return f;
  };
  const origOsc = ctx.createOscillator;
  ctx.createOscillator = () => {
    const o = origOsc();
    const origSet = o.frequency.setValueAtTime;
    o.frequency.setValueAtTime = (val, t) => {
      oscFreqs.push(val);
      return origSet(val, t);
    };
    return o;
  };

  const Sound = loadAudio(ctx);
  Sound.start();

  // Each single swing (Hit 1, Hit 2, Hit 3) must produce EXACTLY 1 coherent whoosh sweep (never choppy double/triple swooshes!)
  const countSweeps = (fn) => {
    const before = filterSweeps.length;
    fn();
    return filterSweeps.length - before;
  };
  assert.equal(countSweeps(() => Sound.swing(1)), 1, 'Hit 1 must produce exactly 1 clean whoosh sweep');
  assert.equal(countSweeps(() => Sound.swing(2)), 1, 'Hit 2 must produce exactly 1 clean whoosh sweep (not 2 swooshes on 1 swing!)');
  assert.equal(countSweeps(() => Sound.swing(3)), 1, 'Hit 3 Spin360 must produce 1 continuous sweeping whirlwind roar (not 3 choppy swooshes!)');
  assert.equal(countSweeps(() => Sound.swing('dashWhirl')), 1, 'dashWhirl must produce 1 continuous sweeping whirlwind roar');
  assert.equal(countSweeps(() => Sound.swing('sprint')), 1, 'sprint drill must produce 1 continuous whir sweep');
  assert.equal(countSweeps(() => Sound.swing('plunge')), 1, 'plunge must produce 1 clean dive whoosh');
  Sound.hitImpact(false);
  Sound.hitImpact(true);

  assert.equal(filterSweeps.length, 6, `All 6 melee moves must emit 1 clean Doppler bandpass sweep each, got ${filterSweeps.length}`);
  const allowedPitchClasses = new Set([0, 2, 4, 5, 7, 9, 11]);
  for (const hz of oscFreqs) {
    if (hz >= 300) {
      const midi = Math.round(69 + 12 * Math.log2(hz / 440));
      const pc = ((midi % 12) + 12) % 12;
      assert.ok(allowedPitchClasses.has(pc), `Combat tonal note ${hz.toFixed(2)}Hz (pc=${pc}) must stay strictly on-key in C-D-E-F-G-A-B`);
    }
  }
});

// ---------- Story 011: the music makes one change at a time (Music GDD Rules 8, 10, 12; Edge Cases, "third place") ----------

// Runs the look-ahead scheduler on the mock clock for `seconds` of audio time, one 25 ms tick at a time.
function runClock(Sound, ctx, seconds) {
  const end = ctx.currentTime + seconds;
  while (ctx.currentTime < end - 1e-9) {
    ctx.currentTime = Math.min(end, ctx.currentTime + 0.025);
    Sound._tick();
  }
}

// What the music plays from: { steady: mode } or { from: mode, to: mode, p }.
function musicState(Sound) {
  const th = Sound._musicTheme();
  return th._from ? { from: th._from.mode, to: th._to.mode, p: th._p } : { steady: th.mode };
}

function modeOf(Sound, id) {
  return Sound.getRegionTheme(id).mode;
}

test('a third region asked for while the music is changing waits its turn, then the music changes to it', () => {
  // Arrange: a quarter of the way from the Sanctuary's music to Sunlit Ruins'
  const ctx = makeMockAudioContext();
  const Sound = loadAudio(ctx);
  Sound.start();
  Sound.setRegion('sunlitRuins');
  runClock(Sound, ctx, 4);
  const before = musicState(Sound);
  assert.equal(before.to, modeOf(Sound, 'sunlitRuins'));
  assert.ok(Math.abs(before.p - 0.25) < 0.01, `p is about 0.25 after 4 s (got ${before.p})`);

  // Act: two more regions are asked for while it is still changing
  Sound.setRegion('whisperingForest');
  Sound.setRegion('twilightCoast');

  // Assert: the running change carries on untouched, and only the latest request waits
  assert.deepEqual(musicState(Sound), before, 'the change to Sunlit Ruins carries on from where it was');
  assert.equal(Sound.getRegion(), 'twilightCoast');
  runClock(Sound, ctx, 13);
  const next = musicState(Sound);
  assert.equal(next.from, modeOf(Sound, 'sunlitRuins'), 'the next change starts from Sunlit Ruins, where the first one ended');
  assert.equal(next.to, modeOf(Sound, 'twilightCoast'), 'Whispering Forest was replaced in the queue by Twilight Coast');
  assert.ok(next.p < 0.1, `the next change starts at p = 0 (got ${next.p})`);
  runClock(Sound, ctx, 17);
  assert.deepEqual(musicState(Sound), { steady: modeOf(Sound, 'twilightCoast') });
});

test('turning back mid-change reverses it from where it is, and no voice or melody note already handed over flips', () => {
  // Arrange: p = 0.25 toward Sunlit Ruins, so chord voice 0 and the early melody slots are already Sunlit Ruins'
  const ctx = makeMockAudioContext();
  const Sound = loadAudio(ctx);
  Sound.start();
  Sound.setRegion('sunlitRuins');
  runClock(Sound, ctx, 4);
  const heard = () => {
    const th = Sound._musicTheme();
    return {
      chords: [0, 1, 2, 3].map((i) => Sound.morphChord(th._from, th._to, th._p, i)),
      melody: Array.from({ length: 32 }, (_, s) => Sound.morphMotifNote(th._from, th._to, th._p, s)),
    };
  };
  const before = heard();

  // Act: back to the Sanctuary
  Sound.setRegion('sanctuary');

  // Assert: nothing changes at the turn; the same pair runs back down at the same rate
  assert.deepEqual(heard(), before, 'every chord voice, bass and melody slot is the same just after the turn');
  runClock(Sound, ctx, 2);
  const mid = musicState(Sound);
  assert.equal(mid.from, modeOf(Sound, 'sanctuary'), 'the roles do not swap');
  assert.equal(mid.to, modeOf(Sound, 'sunlitRuins'));
  assert.ok(Math.abs(mid.p - 0.125) < 0.01, `p runs down from 0.25 to 0.125 in 2 s (got ${mid.p})`);
  runClock(Sound, ctx, 2.1);
  assert.deepEqual(musicState(Sound), { steady: modeOf(Sound, 'sanctuary') }, 'it ends on the Sanctuary 4 s after the turn');
});

test('while muted, a change still runs to its end, every counter keeps time, and no note is made', () => {
  // Arrange and act: the same change twice, once with the sound on and once muted before it starts
  const run = (muted) => {
    const ctx = makeMockAudioContext();
    const Sound = loadAudio(ctx);
    Sound.start();
    if (muted) Sound.toggle();
    const nodesBefore = ctx.calls.length;
    Sound.setRegion('sunlitRuins');
    runClock(Sound, ctx, 20);
    return { Sound, made: ctx.calls.length - nodesBefore };
  };
  const loud = run(false);
  const quiet = run(true);

  // Assert
  assert.deepEqual(musicState(quiet.Sound), { steady: modeOf(quiet.Sound, 'sunlitRuins') }, 'the change ended while muted');
  for (const k of ['beatIndex', 'barIndex', 'chordIndex']) {
    assert.equal(quiet.Sound[k], loud.Sound[k], `${k} matches the run with the sound on`);
  }
  assert.ok(loud.made > 0, 'the run with the sound on made notes');
  assert.equal(quiet.made, 0, 'no sound node is made while muted');
});

// Runs the scheduler until the music is steady again (no transformation, nothing waiting), at most capSeconds.
function runUntilSteady(Sound, ctx, capSeconds = 60) {
  const end = ctx.currentTime + capSeconds;
  while ((Sound._morph || Sound._queued) && ctx.currentTime < end) runClock(Sound, ctx, 0.025);
}

test('a turn-back or a request for where the music is heading clears a waiting region', () => {
  // Arrange: toward Sunlit Ruins with Twilight Coast waiting
  const make = () => {
    const ctx = makeMockAudioContext();
    const Sound = loadAudio(ctx);
    Sound.start();
    Sound.setRegion('sunlitRuins');
    runClock(Sound, ctx, 4);
    Sound.setRegion('twilightCoast');
    return { ctx, Sound };
  };
  const back = make();
  const ahead = make();

  // Act: one turns back to the Sanctuary, the other asks again for Sunlit Ruins
  back.Sound.setRegion('sanctuary');
  ahead.Sound.setRegion('sunlitRuins');
  runUntilSteady(back.Sound, back.ctx);
  runUntilSteady(ahead.Sound, ahead.ctx);
  runClock(back.Sound, back.ctx, 20);
  runClock(ahead.Sound, ahead.ctx, 20);

  // Assert: each ends where it was last sent, and Twilight Coast never starts
  assert.deepEqual(musicState(back.Sound), { steady: modeOf(back.Sound, 'sanctuary') });
  assert.equal(back.Sound.getRegion(), 'sanctuary');
  assert.deepEqual(musicState(ahead.Sound), { steady: modeOf(ahead.Sound, 'sunlitRuins') });
  assert.equal(ahead.Sound.getRegion(), 'sunlitRuins');
});

test('turned back past the halfway point, the source groove returns on a bar line below 0.5 and the change ends on the source', () => {
  // Arrange: p = 0.625 toward Sunlit Ruins, so its groove already plays
  const ctx = makeMockAudioContext();
  const Sound = loadAudio(ctx);
  Sound.start();
  Sound.setRegion('sunlitRuins');
  runClock(Sound, ctx, 10);
  const ruinsGroove = Sound.getRegionTheme('sunlitRuins').groove;
  const homeGroove = Sound.getRegionTheme('sanctuary').groove;
  assert.equal(Sound._musicTheme().groove, ruinsGroove);

  // Act: back to the Sanctuary
  Sound.setRegion('sanctuary');

  // Assert: the groove stays Sunlit Ruins' above 0.5, is the Sanctuary's well below it, and the change ends there
  runClock(Sound, ctx, 1.5); // p = 0.53
  assert.equal(Sound._musicTheme().groove, ruinsGroove, 'above p 0.5 the groove has not switched back');
  runClock(Sound, ctx, 4.5); // p = 0.25, more than a bar after p fell below 0.5
  assert.equal(Sound._musicTheme().groove, homeGroove, 'below p 0.5 the groove switched back on a bar line');
  runUntilSteady(Sound, ctx);
  assert.deepEqual(musicState(Sound), { steady: modeOf(Sound, 'sanctuary') });
});

test('turning back twice keeps the same pair and progress, and asking for where it is heading never turns it', () => {
  // Arrange: p = 0.25 toward Sunlit Ruins
  const ctx = makeMockAudioContext();
  const Sound = loadAudio(ctx);
  Sound.start();
  Sound.setRegion('sunlitRuins');
  runClock(Sound, ctx, 4);

  // Act and assert: a turn half a second after the last tick counts that half second forward first
  ctx.currentTime += 0.5;
  Sound.setRegion('sanctuary');
  runClock(Sound, ctx, 1); // forward 0.5 s to the turn, then back 1 s: p = 0.25 + 0.03125 - 0.0625
  let s = musicState(Sound);
  assert.equal(s.from, modeOf(Sound, 'sanctuary'));
  assert.equal(s.to, modeOf(Sound, 'sunlitRuins'));
  assert.ok(Math.abs(s.p - 0.21875) < 0.002, `p is 0.21875 (got ${s.p})`);

  // a third region waits, then the place it is heading to (the Sanctuary) is asked for again
  Sound.setRegion('twilightCoast');
  Sound.setRegion('sanctuary');
  runClock(Sound, ctx, 1);
  s = musicState(Sound);
  assert.ok(Math.abs(s.p - 0.15625) < 0.002, `still running down (got ${s.p})`);

  // turned forward again: the same pair, p runs up from where it is
  Sound.setRegion('sunlitRuins');
  runClock(Sound, ctx, 1);
  s = musicState(Sound);
  assert.equal(s.from, modeOf(Sound, 'sanctuary'), 'the roles never swap');
  assert.ok(Math.abs(s.p - 0.21875) < 0.002, `p runs up again (got ${s.p})`);
  runUntilSteady(Sound, ctx);
  assert.deepEqual(musicState(Sound), { steady: modeOf(Sound, 'sunlitRuins') });
});

test('each region plays one melody: every lead note lands on the beat', () => {
  const regions = Object.keys(loadAudio(makeMockAudioContext()).REGIONS);
  for (const id of regions) {
    // Arrange
    const ctx = makeMockAudioContext();
    const Sound = loadAudio(ctx);
    Sound.setRegion(id);
    const times = [];
    Sound.playLeadNote = (freq, t) => times.push(t);
    const startedAt = ctx.currentTime;

    // Act
    Sound.start();
    runClock(Sound, ctx, 30);

    // Assert
    const stepSec = Sound.getRegionTheme(id).stepMs / 1000;
    const offBeat = times.filter((t) => {
      const steps = (t - startedAt) / stepSec;
      return Math.abs(steps - Math.round(steps)) > 0.001;
    });
    assert.ok(times.length > 10, `${id} plays its tune (got ${times.length} notes)`);
    assert.deepEqual(offBeat, [], `${id} has lead notes off the beat`);
  }
});

test('Story 139: the sea swell is slow noise with no notes, louder with strength, silent when muted or not started', () => {
  const ctx = makeMockAudioContext();
  const Sound = loadAudio(ctx);
  Sound.seaSwell(1);
  assert.equal(ctx.calls.length, 0, 'not started');

  Sound.ctx = ctx;
  Sound.master = {};
  Sound.muted = true;
  Sound.seaSwell(1);
  assert.equal(ctx.calls.length, 0, 'muted');

  Sound.muted = false;
  const bursts = [];
  const burst = Sound.noiseBurst.bind(Sound);
  Sound.noiseBurst = (...a) => { bursts.push(a); burst(...a); };
  Sound.seaSwell(0.1);
  Sound.seaSwell(1);
  assert.ok(ctx.calls.some(([kind]) => kind === 'noise'));
  assert.ok(ctx.calls.every(([kind]) => kind !== 'osc'), 'no notes');
  const [soft, loud] = bursts;
  const [, , , seconds, volume, , attack] = loud;
  assert.ok(seconds >= 3 && attack >= 1, `${seconds} s, rising over ${attack} s`);
  assert.ok(volume > soft[4] && volume <= 0.085, `${soft[4]} then ${volume}`);
});
