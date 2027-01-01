/** Lunar Tape amount dial, Level target loudness, level-only neutrality & measured output. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const Module = require('module');

const stubDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hexbloop-tuning-test-'));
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

const AudioProcessor = require('../src/audio-processor');
const { DEFAULT_SETTINGS, mergeWithDefaults, validateSettings } = require('../src/shared/settings-schema');
const ffmpegBin = require('../src/binary-resolver').ffmpeg.path;

(async () => {
    // New dials have sane defaults and stay valid through merge/validation.
    assert.strictEqual(DEFAULT_SETTINGS.lunar.amount, 100);
    assert.strictEqual(DEFAULT_SETTINGS.mastering.targetLufs, -16);
    assert.strictEqual(DEFAULT_SETTINGS.processing.printOnDrop, false);
    assert.deepStrictEqual(validateSettings(mergeWithDefaults({})), []);

    // amount 0 = neutral tape (unity drive, flat EQ, light ratio-2 glue); 100 = full lunar.
    const lunar = { overdrive: 2.8, bass: 2.0, treble: -0.8, compand: { attack: 0.08, ratio: 3.5 }, echo: { delay: 0.4, decay: 0.05 } };
    const neutral = AudioProcessor.applyLunarAmount(lunar, 0);
    assert.strictEqual(neutral.overdrive, 1);
    assert.strictEqual(neutral.bass, 0);
    assert.strictEqual(neutral.treble, 0);
    assert.strictEqual(neutral.compand.ratio, 2);
    assert.strictEqual(AudioProcessor.applyLunarAmount(lunar, 1), lunar);
    const half = AudioProcessor.applyLunarAmount(lunar, 0.5);
    assert(Math.abs(half.overdrive - 1.9) < 1e-9);
    assert(Math.abs(half.compand.ratio - 2.75) < 1e-9);
    assert.strictEqual(AudioProcessor.resolveLunarAmount({ lunar: { amount: 250 } }), 1);
    assert.strictEqual(AudioProcessor.resolveLunarAmount({ lunar: { amount: -10 } }), 0);
    assert.strictEqual(AudioProcessor.resolveLunarAmount({}), 1);

    // Level-only (Master on, Lunar Tape off) is neutral: no tape EQ, no glue compressor.
    const levelOnly = AudioProcessor.buildMasteringFilters({ processing: { mastering: true, compressing: false }, mastering: { targetLufs: -14 } });
    assert(!levelOnly.some(f => f.startsWith('equalizer=')), 'level-only must not colour with tape EQ');
    assert(!levelOnly.some(f => f.startsWith('acompressor=')), 'level-only must not add glue compression');
    assert(levelOnly.includes('loudnorm=I=-14:TP=-1.5:LRA=11'));
    assert(levelOnly.includes('alimiter=limit=0.82'));

    const full = AudioProcessor.buildMasteringFilters({ processing: { mastering: true, compressing: true }, mastering: { targetLufs: -18 } }, { alreadyCompanded: true });
    assert(full.some(f => f.startsWith('equalizer=')));
    assert(!full.some(f => f.startsWith('acompressor=')), 'already-companded sox stage avoids double glue');
    assert(full.includes('loudnorm=I=-18:TP=-1.5:LRA=11'));
    const fullNoCompand = AudioProcessor.buildMasteringFilters({ processing: { mastering: true, compressing: true } }, { alreadyCompanded: false });
    assert(fullNoCompand.some(f => f.startsWith('acompressor=')));
    assert.strictEqual(AudioProcessor.resolveTargetLufs({ mastering: { targetLufs: -99 } }), -24);
    assert.strictEqual(AudioProcessor.resolveTargetLufs({}), -16);

    // Real finished-file measurement: measure true peak + loudness distinct from target.
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hexbloop-tuning-audio-'));
    try {
        const source = path.join(root, 'tone.wav');
        spawnSync(ffmpegBin, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i',
            'sine=frequency=220:duration=1.2', '-af', 'volume=0.2', '-ar', '48000', '-c:a', 'pcm_s24le', source], { stdio: 'inherit' });
        const settings = structuredClone(DEFAULT_SETTINGS);
        settings.processing.compressing = false;
        settings.processing.mastering = true;
        settings.processing.coverArt = false;
        settings.processing.metadata = false;
        settings.processing.renaming = false;
        settings.output.format = 'wav';
        settings.mastering.targetLufs = -16;
        const output = path.join(root, 'level-only.wav');
        const outcome = await AudioProcessor.processFile(source, output, { settings, measure: true });
        assert(outcome.success, 'level-only render should succeed');
        assert.strictEqual(outcome.targetLufs, -16);
        assert(Number.isFinite(outcome.measured.integratedLufs), 'measured loudness returned');
        assert(Number.isFinite(outcome.measured.truePeakDbtp), 'measured true peak returned');
        assert(fs.existsSync(output));
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }

    fs.rmSync(stubDir, { recursive: true, force: true });
    console.log('Tuning: amount dial, target loudness, level-only neutrality and measured output pass');
})().catch(error => { console.error(error); process.exit(1); });
