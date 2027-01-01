#!/usr/bin/env node
/**
 * Matched-loudness listening test for Hexbloop's Lunar Tape + Master chain.
 *
 * Renders real processed files through the same AudioProcessor the app uses,
 * measures integrated loudness and true peak with FFmpeg's EBU R128 meter,
 * then writes a level-matched WAV pair so the ear compares tone, not volume.
 *
 * Usage:
 *   node scripts/matched-listening-test.js <track.wav> [more tracks...] [--out <dir>] [--echo]
 *
 * Outputs in <dir> (default ./listening-test-out):
 *   <name>-A-source-matched.wav     source, gain-matched to the shared loudness
 *   <name>-B-bloop-matched.wav      Lunar Tape + Master, gain-matched
 *   <name>-B-bloop-192k.mp3         same finished audio as the tiny delivery MP3
 *   listening-report.json           measured LUFS + true peak for every file
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');
const Module = require('module');

// Minimal Electron stub so AudioProcessor/PreferencesManager can load in Node.
const stubDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hexbloop-listening-'));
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
const LunarProcessor = require('../src/lunar-processor');
const { DEFAULT_SETTINGS } = require('../src/shared/settings-schema');
const ffmpegBin = require('../src/binary-resolver').ffmpeg.path;

function parseArgs(argv) {
    const inputs = [];
    let outDir = path.join(process.cwd(), 'listening-test-out');
    let echo = false;
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--out') { outDir = path.resolve(argv[++i]); continue; }
        if (arg === '--echo') { echo = true; continue; }
        if (arg === '--help' || arg === '-h') {
            console.log('Usage: node scripts/matched-listening-test.js <track...> [--out <dir>] [--echo]');
            process.exit(0);
        }
        inputs.push(path.resolve(arg));
    }
    return { inputs, outDir, echo };
}

function measureLoudness(filePath) {
    const { spawnSync } = require('child_process');
    const result = spawnSync(ffmpegBin, ['-hide_banner', '-nostats', '-i', filePath, '-filter_complex', 'ebur128=peak=true', '-f', 'null', '-'], {
        encoding: 'utf8', maxBuffer: 8 * 1024 * 1024
    });
    const output = `${result.stdout || ''}\n${result.stderr || ''}`;
    const summaryIndex = output.lastIndexOf('Summary:');
    const summary = summaryIndex >= 0 ? output.slice(summaryIndex) : output;
    const integrated = summary.match(/I:\s*(-?[\d.]+)\s*LUFS/);
    const truePeak = summary.match(/Peak:\s*(-?[\d.]+)\s*dBFS/);
    return {
        integratedLufs: integrated ? Number(integrated[1]) : null,
        truePeakDbfs: truePeak ? Number(truePeak[1]) : null
    };
}

function renderGainMatched(inputPath, outputPath, gainDb) {
    if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath);
    execFileSync(ffmpegBin, ['-hide_banner', '-loglevel', 'error', '-y', '-i', inputPath,
        '-af', `volume=${gainDb.toFixed(2)}dB`, '-c:a', 'pcm_s24le', outputPath], { stdio: 'inherit' });
}

function renderTinyMp3(inputPath, outputPath) {
    if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath);
    execFileSync(ffmpegBin, ['-hide_banner', '-loglevel', 'error', '-y', '-i', inputPath,
        '-c:a', 'libmp3lame', '-b:a', '192k', outputPath], { stdio: 'inherit' });
}

function buildTestSettings(echo) {
    const settings = structuredClone(DEFAULT_SETTINGS);
    settings.processing.compressing = true;
    settings.processing.echo = Boolean(echo);
    settings.processing.mastering = true;
    settings.processing.coverArt = false;
    settings.processing.metadata = false;
    settings.processing.renaming = false;
    settings.output.format = 'wav';
    settings.output.sampleRate = 0;
    // Pin today's lunar sound so the A/B pair is reproducible on another night.
    const lunar = LunarProcessor.getInfluencedParameters();
    settings.lunar.pin = JSON.stringify({ ...lunar, pinnedAt: new Date().toISOString() });
    return settings;
}

async function runTrack(inputPath, outDir, settings) {
    const baseName = path.basename(inputPath, path.extname(inputPath)).replace(/[^a-zA-Z0-9._-]+/g, '_');
    const processedPath = path.join(outDir, `${baseName}-processed.wav`);
    if (fs.existsSync(processedPath)) fs.unlinkSync(processedPath);

    const result = await AudioProcessor.processFile(inputPath, processedPath, { settings });
    if (!result?.success) throw new Error(`Hexbloop could not render ${path.basename(inputPath)}: ${result?.reason || 'unknown error'}`);

    const sourceMeasured = measureLoudness(inputPath);
    const processedMeasured = measureLoudness(processedPath);
    if (sourceMeasured.integratedLufs == null || processedMeasured.integratedLufs == null) {
        throw new Error(`Could not measure loudness for ${path.basename(inputPath)}`);
    }

    // Shared matched loudness: quietest file, or lower if a boost would cross -1 dBTP.
    const ceilingDbfs = -1.0;
    const sourceMaxTarget = ceilingDbfs - (sourceMeasured.truePeakDbfs ?? 0) + sourceMeasured.integratedLufs;
    const processedMaxTarget = ceilingDbfs - (processedMeasured.truePeakDbfs ?? 0) + processedMeasured.integratedLufs;
    const matchedTargetLufs = Math.floor(Math.min(
        sourceMeasured.integratedLufs, processedMeasured.integratedLufs, sourceMaxTarget, processedMaxTarget
    ) * 10) / 10;

    const aMatched = path.join(outDir, `${baseName}-A-source-matched.wav`);
    const bMatched = path.join(outDir, `${baseName}-B-bloop-matched.wav`);
    const bMp3 = path.join(outDir, `${baseName}-B-bloop-192k.mp3`);
    renderGainMatched(inputPath, aMatched, matchedTargetLufs - sourceMeasured.integratedLufs);
    renderGainMatched(processedPath, bMatched, matchedTargetLufs - processedMeasured.integratedLufs);
    renderTinyMp3(processedPath, bMp3);

    const record = {
        track: path.basename(inputPath),
        source: { file: inputPath, ...sourceMeasured },
        processed: { file: processedPath, ...processedMeasured },
        matchedTargetLufs,
        matched: {
            aSource: { file: aMatched, gainDb: Number((matchedTargetLufs - sourceMeasured.integratedLufs).toFixed(2)), ...measureLoudness(aMatched) },
            bBloop: { file: bMatched, gainDb: Number((matchedTargetLufs - processedMeasured.integratedLufs).toFixed(2)), ...measureLoudness(bMatched) }
        },
        tinyMp3: { file: bMp3, ...measureLoudness(bMp3) }
    };
    if (!result.metadata) delete record.metadata;
    return record;
}

async function main() {
    const { inputs, outDir, echo } = parseArgs(process.argv.slice(2));
    if (!inputs.length) {
        console.error('Give me at least one track: node scripts/matched-listening-test.js <track.wav> [--out <dir>] [--echo]');
        process.exit(1);
    }
    for (const input of inputs) {
        if (!fs.existsSync(input)) { console.error(`Missing track: ${input}`); process.exit(1); }
    }
    fs.mkdirSync(outDir, { recursive: true });
    const settings = buildTestSettings(echo);
    const lunarLabel = JSON.parse(settings.lunar.pin).settingLabel;
    const report = {
        generatedAt: new Date().toISOString(),
        echo,
        lunarSetting: lunarLabel,
        chain: ['Lunar Tape', echo ? 'Echo' : 'Echo off', 'Master'],
        tracks: []
    };

    for (const input of inputs) {
        const record = await runTrack(input, outDir, settings);
        report.tracks.push(record);
        console.log(`\n${record.track}  (${lunarLabel})`);
        console.log(`  Source        ${record.source.integratedLufs.toFixed(1)} LUFS · ${record.source.truePeakDbfs?.toFixed(1) ?? '?'} dBTP`);
        console.log(`  Processed     ${record.processed.integratedLufs.toFixed(1)} LUFS · ${record.processed.truePeakDbfs?.toFixed(1) ?? '?'} dBTP`);
        console.log(`  Matched pair  both ${record.matched.aSource.integratedLufs.toFixed(1)} / ${record.matched.bBloop.integratedLufs.toFixed(1)} LUFS (target ${record.matchedTargetLufs.toFixed(1)})`);
        console.log(`  Listen: ${path.basename(record.matched.aSource.file)}  ↔  ${path.basename(record.matched.bBloop.file)}`);
        console.log(`  Tiny MP3: ${path.basename(record.tinyMp3.file)} (${record.tinyMp3.integratedLufs.toFixed(1)} LUFS)`);
    }

    const reportPath = path.join(outDir, 'listening-report.json');
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
    console.log(`\nReport: ${reportPath}`);
    console.log('Listen for: snare losing its crack · low-mids piling up · room noise swelling between lines.');
    fs.rmSync(stubDir, { recursive: true, force: true });
}

if (require.main === module) {
    main().catch(error => { console.error(error.message || error); process.exit(1); });
}

module.exports = { measureLoudness, buildTestSettings };
