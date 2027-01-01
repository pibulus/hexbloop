/** Lunar Tape echo gate, human lunar label and pinned setting recall. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

const stubDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hexbloop-lunar-test-'));
const stubPath = path.join(stubDir, 'electron-stub.js');
const electron = { app: { getPath: () => stubDir } };
const originalResolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...args) {
    if (request === 'electron') {
        require.cache[stubPath] = { id: stubPath, filename: stubPath, loaded: true, exports: electron };
        return stubPath;
    }
    return originalResolve.call(this, request, ...args);
};

const LunarProcessor = require('../src/lunar-processor');
const AudioProcessor = require('../src/audio-processor');
const { DEFAULT_SETTINGS, mergeWithDefaults, validateSettings } = require('../src/shared/settings-schema');

// Echo sits behind its switch and is off by default; pin starts empty.
assert.strictEqual(DEFAULT_SETTINGS.processing.echo, false);
assert.strictEqual(DEFAULT_SETTINGS.lunar.pin, '');
assert.deepStrictEqual(validateSettings(mergeWithDefaults({})), []);

// Human-readable lunar setting (e.g. "Waning Crescent · muffled warmth").
const live = LunarProcessor.getInfluencedParameters(new Date('2027-01-02T03:00:00'));
assert(live.settingLabel.includes(' · '), 'settingLabel should be human readable');
assert(live.settingLabel.startsWith(live.moonPhase));
assert(live.mood && live.mood.length > 2);

// Echo only enters the sox / FFmpeg chain when an echo object is present.
const baseInfluences = {
    overdrive: 2.2, bass: 1.4, treble: 0.2,
    echo: { delay: 0.35, decay: 0.05 },
    compand: { attack: 0.06, ratio: 3 }
};
const withEcho = AudioProcessor.buildSoxArgs('in.wav', 'out.wav', baseInfluences);
assert(withEcho.includes('echo'), 'echo object turns on the sox echo stage');
const withoutEcho = AudioProcessor.buildSoxArgs('in.wav', 'out.wav', { ...baseInfluences, echo: null });
assert(!withoutEcho.includes('echo'), 'echo off keeps echo out of circuit');
assert.strictEqual(withEcho.length - withoutEcho.length, 5, 'echo stage adds exactly its five args');

// Pin snapshot round-trips through settings JSON, and garbage never pins.
const pinJson = JSON.stringify({ ...live, pinnedAt: '2027-01-02T03:00:00.000Z' });
const parsed = AudioProcessor.parsePinnedLunar(pinJson);
assert(parsed, 'valid pin snapshot parses');
assert.strictEqual(parsed.settingLabel, live.settingLabel);
assert.strictEqual(parsed.overdrive, live.overdrive);
assert.strictEqual(parsed.echo.delay, live.echo.delay);
assert.strictEqual(AudioProcessor.parsePinnedLunar(''), null);
assert.strictEqual(AudioProcessor.parsePinnedLunar('not json'), null);
assert.strictEqual(AudioProcessor.parsePinnedLunar('{"overdrive":"nope"}'), null);

// The new keys survive merge + validation (and older settings migrate cleanly).
const merged = mergeWithDefaults({ lunar: { pin: pinJson }, processing: { echo: true } });
assert.deepStrictEqual(validateSettings(merged), []);
assert.strictEqual(merged.processing.echo, true);
assert.strictEqual(merged.lunar.pin, pinJson);

fs.rmSync(stubDir, { recursive: true, force: true });
console.log('Lunar Tape: echo switch, human lunar label and pinned snapshot recall pass');
