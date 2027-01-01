/**
 * @fileoverview Hexbloop Electron main process
 * @author Hexbloop Audio Labs
 * @description Main process for the chaos magic audio engine
 */

const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn, spawnSync } = require('child_process');

// Audio processing modules
const AudioProcessor = require('./src/audio-processor');
const LunarProcessor = require('./src/lunar-processor');
const NameGenerator = require('./src/name-generator');
const BatchNamingEngine = require('./src/batch/batch-naming-engine');

// Menu system
const { MenuBuilder } = require('./src/menu/menu-builder');
const { getPreferencesManager } = require('./src/menu/preferences');
const { PreferencesWindow } = require('./src/menu/preferences-window');
const { resolveUniqueOutputPath } = require('./src/shared/output-path');
const { planProcessing } = require('./src/shared/processing-plan');
const { discoverAudioPaths, SUPPORTED_EXTENSIONS } = require('./src/shared/discover-audio');

let mainWindow;
let preferencesWindow;

// Paths the renderer is allowed to read back for A/B playback: only files
// this session actually processed (inputs) or produced (outputs). Prevents
// the renderer from asking the main process to read arbitrary disk paths.
const playbackAllowlist = new Map(); // Selected A/B pair and canonical targets, at most two
let playbackPairs = [];
let lastOutputPath = null;
let auditionTempDir = null;

function cleanupAuditionTemp() {
    if (!auditionTempDir) return;
    try { fs.rmSync(auditionTempDir, { recursive: true, force: true }); } catch (e) { /* noop */ }
    auditionTempDir = null;
}

// A/B playback loads a file fully into renderer memory (original + processed
// at once), so cap what we'll hand back — a multi-hour WAV would OOM the tab.
const MAX_PLAYBACK_BYTES = 24 * 1024 * 1024;

// === Window Management ===
function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1200,
        height: 800,
        minWidth: 800,
        minHeight: 600,
        title: 'Hexbloop',
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            webSecurity: true,  // Drag-drop works with webUtils now
            sandbox: false,     // Required for IPC functionality
            enableRemoteModule: false,
            allowRunningInsecureContent: false,
            experimentalFeatures: false,
            preload: path.join(__dirname, 'preload.js')
        },
        titleBarStyle: 'hiddenInset',
        backgroundColor: '#0D0D1A',
        show: false
    });

    mainWindow.loadFile(path.join(__dirname, 'src/renderer/index.html'));
    
    // Initialize menu system
    const menuBuilder = new MenuBuilder(mainWindow);
    const menu = menuBuilder.buildMenu();
    require('electron').Menu.setApplicationMenu(menu);
    const preferencesManager = getPreferencesManager();
    const unsubscribe = preferencesManager.onChange(settings => {
        menuBuilder.updateMenu();
        for (const window of BrowserWindow.getAllWindows()) {
            if (!window.isDestroyed()) window.webContents.send('settings-changed', settings);
        }
    });
    preferencesManager.whenReady().then(() => menuBuilder.updateMenu());

    // Show window when ready to prevent visual flash
    mainWindow.once('ready-to-show', () => {
        mainWindow.show();
        mainWindow.setTitle('Hexbloop');
    });

    // Workaround: intercept file:// navigation to handle drag-drop
    mainWindow.webContents.on('will-navigate', (event, navigationUrl) => {
        let parsedUrl;
        try {
            parsedUrl = new URL(navigationUrl);
        } catch {
            event.preventDefault();
            return;
        }
        if (parsedUrl.protocol === 'file:') {
            event.preventDefault();

            const filePath = decodeURIComponent(parsedUrl.pathname);
            console.log('🔍 Detected file drag:', filePath);

            if (/\.(mp3|wav|m4a|aiff|aif|flac|ogg|aac|opus|wma|mka|ape|alac|wv|au|snd|voc|8svx|amb|caf)$/i.test(filePath)) {
                mainWindow.webContents.send('file-dropped', [filePath]);
            }
        }
    });

    // Performance monitoring
    mainWindow.webContents.on('did-finish-load', async () => {
        try {
            const memoryInfo = await process.getProcessMemoryInfo();
            // Memory values are in KB, convert to MB  
            const privateMB = Math.round(memoryInfo.private / 1024);
            console.log(`📊 Memory usage: ${privateMB}MB`);
        } catch (err) {
            console.log('📊 Memory monitoring available');
        }
    });

    // Open DevTools in development
    if (process.env.NODE_ENV === 'development') {
        mainWindow.webContents.openDevTools();
    }

    // On macOS the app keeps running after the window closes — clear the
    // reference so menu/IPC handlers don't touch a destroyed window
    mainWindow.on('closed', () => {
        unsubscribe();
        mainWindow = null;
    });
}

// A live main window, or null (macOS keeps the app alive with no windows)
function getMainWindow() {
    return mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
}

// === Preferences Window ===
async function showPreferencesWindow() {
    try {
        console.log('🔧 showPreferencesWindow called');

        if (!getMainWindow()) {
            console.error('❌ Main window not available');
            return;
        }
        
        if (!preferencesWindow) {
            console.log('📦 Creating new PreferencesWindow instance');
            preferencesWindow = new PreferencesWindow(mainWindow);
        }
        
        console.log('🎯 Calling preferencesWindow.show()');
        const window = await preferencesWindow.show();
        console.log('✅ Preferences window should be visible:', window ? 'YES' : 'NO');
        
        // Force show and focus as a fallback
        if (window && !window.isDestroyed()) {
            window.show();
            window.focus();
            console.log('🔍 Forced show and focus on preferences window');
        }
        
        return window;
    } catch (error) {
        console.error('❌ Error showing preferences window:', error);
        console.error('Stack trace:', error.stack);
    }
}

// Export for menu-builder
module.exports.showPreferencesWindow = showPreferencesWindow;

// === App Lifecycle ===
app.setName('Hexbloop');
app.whenReady().then(async () => {
    app.setName('Hexbloop');
    // Load persisted settings before the window can accept a dropped file
    await getPreferencesManager().whenReady();
    createWindow();
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
    }
});

// === IPC Handlers ===
ipcMain.handle('open-preferences', async () => {
    await showPreferencesWindow();
});

ipcMain.handle('process-audio', async (event, filePaths) => {
    const results = [];
    let firstSuccessfulOutput = null;
    
    // Get user preferences for batch processing
    const preferencesManager = getPreferencesManager();
    await preferencesManager.whenReady();
    const settings = preferencesManager.getSettings();
    if (planProcessing(settings, filePaths?.[0] || 'source.wav').noOp) {
        return [{ success: false, skipped: true, reason: 'No stages active' }];
    }
    const discovery = await discoverAudioPaths(filePaths, { outputDirectory: settings.ui.outputFolder });
    results.push(...discovery.skipped);
    const discoveredPaths = discovery.files;
    if (!discoveredPaths.length) return results.length ? results :
        [{ success: false, skipped: true, reason: 'No supported audio files' }];
    playbackAllowlist.clear();
    playbackPairs = [];
    lastOutputPath = null;
    cleanupAuditionTemp();
    
    // Initialize batch naming engine with user preferences
    const namingEngine = new BatchNamingEngine(settings.batch);
    const keepOriginalFilenames = !settings.processing.renaming;
    
    // Determine output directory (with optional session folder)
    // Use the user's configured output folder; fallback matches settings-schema default
    let outputDirectory = settings.ui.outputFolder || path.join(os.homedir(), 'Documents', 'HexbloopOutput');
    
    // Create session folder if enabled
    const sessionFolder = namingEngine.generateSessionFolder();
    if (sessionFolder) {
        outputDirectory = path.join(outputDirectory, sessionFolder);
    }
    
    // Ensure output directory exists
    if (!fs.existsSync(outputDirectory)) {
        fs.mkdirSync(outputDirectory, { recursive: true });
        console.log(`✨ Created output directory: ${outputDirectory}`);
    }
    
    // Session manifest (written at the end when session folders are enabled)
    const manifest = sessionFolder ? {
        timestamp: new Date().toISOString(),
        moonPhase: namingEngine.moonPhase,
        fileCount: discoveredPaths.length,
        settings: settings.batch,
        files: discovery.skipped.map(entry => ({ original: entry.fileName, skipped: true, reason: entry.reason }))
    } : null;

    // Track output paths so two files in a batch (or a rerun with 'keep
    // original filenames') can never silently overwrite each other
    const takenOutputs = new Set();

    for (let i = 0; i < discoveredPaths.length; i++) {
        const filePath = discoveredPaths[i];
        try {
            // Send progress update
            event.sender.send('processing-progress', {
                current: i + 1,
                total: discoveredPaths.length,
                fileName: path.basename(filePath),
                status: 'processing'
            });
            
            // Validate and sanitize input file path
            if (!filePath || typeof filePath !== 'string') {
                throw new Error('Invalid file path provided');
            }
            
            // Resolve to absolute path and check it exists
            const resolvedPath = path.resolve(filePath);
            if (!fs.existsSync(resolvedPath)) {
                throw new Error(`Input file not found: ${path.basename(filePath)}`);
            }
            
            // Ensure file is actually a file, not a directory
            const stats = fs.statSync(resolvedPath);
            if (!stats.isFile()) {
                throw new Error(`Path is not a file: ${path.basename(filePath)}`);
            }
            
            // Validate audio file extension
            // Expanded support for all sox and ffmpeg compatible formats
            const ext = path.extname(resolvedPath).toLowerCase();
            if (!SUPPORTED_EXTENSIONS.has(ext)) {
                throw new Error(`Unsupported audio format: ${ext}`);
            }
            
            // Generate output filename according to the current naming mode
            const generatedName = keepOriginalFilenames
                ? path.parse(resolvedPath).name
                : namingEngine.generateName(resolvedPath, i, discoveredPaths.length);
            const outputFormat = AudioProcessor.resolveOutputFormat(settings, resolvedPath);

            // Uniquify: never clobber an existing file or a batch sibling
            const outputPath = resolveUniqueOutputPath(outputDirectory, generatedName, outputFormat,
                takenOutputs, candidate => fs.existsSync(candidate) || (
                    settings.processing.coverArt && !['mp3', 'flac'].includes(outputFormat) &&
                    fs.existsSync(path.join(path.dirname(candidate), `${path.parse(candidate).name}_cover.png`))));
            const finalName = path.parse(outputPath).name;

            console.log(`🎵 Processing ${i + 1}/${discoveredPaths.length}: ${path.basename(resolvedPath)} -> ${path.basename(outputPath)}`);

            // Process the audio file
            const numbered = discoveredPaths.length > 1 && (settings.batch.numberingStyle !== 'none' ||
                settings.batch.namingScheme === 'sequential');
            const outcome = await AudioProcessor.processFile(resolvedPath, outputPath, {
                settings, trackNumber: numbered ? i + 1 : null, measure: true
            });
            if (outcome.skipped) {
                results.push({ success: false, skipped: true, reason: outcome.reason });
                continue;
            }
            
            // Check if file was actually created
            if (!fs.existsSync(outputPath)) {
                throw new Error('Output file was not created');
            }
            
            results.push({
                success: true,
                originalFile: filePath,
                outputFile: outputPath,
                mysticalName: finalName,
                measured: outcome.measured || null,
                targetLufs: outcome.targetLufs ?? null
            });

            // Allow the renderer to read these two back for A/B playback
            playbackPairs.push({ original: resolvedPath, processed: path.resolve(outputPath) });

            // Update manifest if session folders are enabled
            if (manifest) {
                manifest.files.push({
                    original: path.basename(filePath),
                    output: path.basename(outputPath),
                    success: true
                });
            }
            
            // Remember first successful output for folder opening
            if (!firstSuccessfulOutput) {
                firstSuccessfulOutput = outputPath;
            }
            
        } catch (error) {
            console.error('Audio processing error:', error);
            results.push({
                success: false,
                originalFile: filePath,
                error: error.message
            });

            if (manifest) {
                manifest.files.push({
                    original: path.basename(filePath),
                    success: false,
                    error: error.message
                });
            }
        }
    }

    // Save manifest file if session folders are enabled
    if (manifest) {
        const manifestPath = path.join(outputDirectory, 'manifest.json');
        try {
            fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
            console.log(`📝 Saved session manifest: ${manifestPath}`);
        } catch (error) {
            console.error('Failed to save manifest:', error);
        }
    }
    
    // Log batch memory usage
    try {
        const memInfo = process.memoryUsage();
        const heapMB = Math.round(memInfo.heapUsed / 1024 / 1024);
        const rssMB = Math.round(memInfo.rss / 1024 / 1024);
        console.log(`📊 Batch complete - Node process: ${heapMB}MB heap, ${rssMB}MB RSS (${discoveredPaths.length} discovered files; excludes children)`);
    } catch (e) { /* non-critical */ }

    lastOutputPath = firstSuccessfulOutput;

    return results;
});

// Upstream audition: render a short loop from the first dropped track with the
// current recipe before committing the whole batch. Writes a bare source excerpt
// and the processed excerpt so A/B shares one playhead.
const AUDITION_EXCERPT_SECONDS = 10;
ipcMain.handle('audition-audio', async (_event, filePaths) => {
    const preferencesManager = getPreferencesManager();
    await preferencesManager.whenReady();
    const settings = preferencesManager.getSettings();
    if (!settings.processing?.compressing && !settings.processing?.mastering) {
        return { success: false, skipped: true, reason: 'No sound stages to audition' };
    }
    if (planProcessing(settings, filePaths?.[0] || 'source.wav').noOp) {
        return { success: false, skipped: true, reason: 'No stages active' };
    }
    const discovery = await discoverAudioPaths(filePaths, { outputDirectory: settings.ui.outputFolder });
    const first = discovery.files?.[0];
    if (!first) return { success: false, skipped: true, reason: 'No supported audio files' };

    cleanupAuditionTemp();
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hexbloop-audition-'));
    auditionTempDir = tempDir;
    const sourceExcerpt = path.join(tempDir, 'source-excerpt.wav');
    const processedExcerpt = path.join(tempDir, 'bloop-excerpt.wav');
    const ffmpegBin = require('./src/binary-resolver').ffmpeg.path || 'ffmpeg';
    const trim = spawnSync(ffmpegBin, [
        '-hide_banner', '-loglevel', 'error', '-y', '-i', first,
        '-t', String(AUDITION_EXCERPT_SECONDS), '-map', '0:a:0',
        '-c:a', 'pcm_s24le', sourceExcerpt
    ], { encoding: 'utf8' });
    if (trim.status !== 0) {
        cleanupAuditionTemp();
        return { success: false, error: 'Could not read that track for audition' };
    }

    const previewSettings = structuredClone(settings);
    previewSettings.processing.coverArt = false;
    previewSettings.processing.metadata = false;
    previewSettings.processing.renaming = false;
    previewSettings.output.format = 'wav';
    previewSettings.output.sampleRate = 0;
    try {
        const outcome = await AudioProcessor.processFile(sourceExcerpt, processedExcerpt, {
            settings: previewSettings, measure: true
        });
        if (!outcome?.success) {
            cleanupAuditionTemp();
            return { success: false, error: outcome?.reason || 'Audition failed' };
        }
        const sourceMeasured = AudioProcessor.measureLoudness(sourceExcerpt);
        const processedMeasured = outcome.measured || AudioProcessor.measureLoudness(processedExcerpt);
        const matchTarget = Number.isFinite(sourceMeasured.integratedLufs) && Number.isFinite(processedMeasured.integratedLufs)
            ? Math.min(sourceMeasured.integratedLufs, processedMeasured.integratedLufs)
            : null;
        const matchGainDb = {
            original: matchTarget != null ? Number((matchTarget - sourceMeasured.integratedLufs).toFixed(2)) : 0,
            processed: matchTarget != null ? Number((matchTarget - processedMeasured.integratedLufs).toFixed(2)) : 0
        };
        playbackPairs = [{ original: sourceExcerpt, processed: processedExcerpt }];
        playbackAllowlist.clear();
        return {
            success: true,
            audition: true,
            originalFile: sourceExcerpt,
            outputFile: processedExcerpt,
            fileName: path.basename(first),
            totalFiles: discovery.files.length,
            excerptSeconds: AUDITION_EXCERPT_SECONDS,
            measured: processedMeasured,
            sourceMeasured,
            targetLufs: outcome.targetLufs ?? AudioProcessor.resolveTargetLufs(settings),
            matchGainDb
        };
    } catch (error) {
        cleanupAuditionTemp();
        return { success: false, error: error.message };
    }
});

// Preview batch naming without processing
ipcMain.handle('preview-batch-naming', async (event, filePaths) => {
    const preferencesManager = getPreferencesManager();
    await preferencesManager.whenReady();
    const settings = preferencesManager.getSettings();
    const keepOriginalFilenames = !settings.processing.renaming;
    const namingSettings = keepOriginalFilenames
        ? { ...settings.batch, namingScheme: 'preserve', prefix: '', suffix: '',
            preserveOriginal: false, numberingStyle: 'none' }
        : settings.batch;
    const namingEngine = new BatchNamingEngine(namingSettings);
    return namingEngine.previewBatch(filePaths,
        filePath => AudioProcessor.resolveOutputFormat(settings, filePath), settings.ui.outputFolder);
});

ipcMain.handle('select-files', async () => {
    const dialogOptions = {
        properties: ['openFile', 'multiSelections'],
        filters: [
            { name: 'Audio Files', extensions: [
                ...[...SUPPORTED_EXTENSIONS].map(ext => ext.slice(1))
            ]},
            { name: 'Common Formats', extensions: ['mp3', 'wav', 'flac', 'aac', 'm4a', 'ogg'] },
            { name: 'All Files', extensions: ['*'] }
        ]
    };

    const parent = getMainWindow();
    const result = parent
        ? await dialog.showOpenDialog(parent, dialogOptions)
        : await dialog.showOpenDialog(dialogOptions);

    return result.filePaths;
});

ipcMain.handle('select-folders', async () => {
    const parent = getMainWindow();
    const options = { properties: ['openDirectory', 'multiSelections'], title: 'Choose Audio Folder' };
    const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
    return result.filePaths;
});

ipcMain.handle('open-output', async () => {
    if (lastOutputPath && fs.existsSync(lastOutputPath)) {
        shell.showItemInFolder(lastOutputPath);
        return true;
    }
    const folder = getPreferencesManager().getSetting('ui.outputFolder');
    if (folder && fs.existsSync(folder)) {
        return (await shell.openPath(folder)) === '';
    }
    return false;
});

ipcMain.handle('select-preview-pair', (_event, originalPath, processedPath) => {
    const original = path.resolve(originalPath || '');
    const processed = path.resolve(processedPath || '');
    if (!playbackPairs.some(pair => pair.original === original && pair.processed === processed)) {
        throw new Error('Preview pair is not part of the current batch');
    }
    playbackAllowlist.clear();
    playbackAllowlist.set(original, fs.realpathSync(original));
    playbackAllowlist.set(processed, fs.realpathSync(processed));
    return true;
});

// Read an audio file's bytes for in-app A/B playback.
// The renderer can't load file:// URLs directly (webSecurity + CSP),
// so we hand it the raw bytes and it builds a Blob URL.
const AUDIO_MIME_TYPES = {
    '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4',
    '.aiff': 'audio/aiff', '.aif': 'audio/aiff', '.flac': 'audio/flac',
    '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.aac': 'audio/aac',
    '.caf': 'audio/x-caf', '.au': 'audio/basic'
};

ipcMain.handle('read-audio-file', async (event, filePath) => {
    try {
        if (!filePath || typeof filePath !== 'string') {
            throw new Error('Invalid file path');
        }

        const resolvedPath = path.resolve(filePath);

        // Only files this session processed may be read back — the renderer
        // can't coax the main process into reading arbitrary disk paths
        if (!playbackAllowlist.has(resolvedPath)) {
            throw new Error('File not available for playback');
        }

        if (!fs.existsSync(resolvedPath)) {
            throw new Error('File not found');
        }

        const link = fs.lstatSync(resolvedPath);
        if (link.isSymbolicLink() || fs.realpathSync(resolvedPath) !== playbackAllowlist.get(resolvedPath)) {
            throw new Error('Preview path changed since processing');
        }
        const stats = fs.statSync(resolvedPath);
        if (!stats.isFile()) {
            throw new Error('Path is not a file');
        }

        // One side loads on demand. Large files stay on disk; no two-by-200 MB IPC.
        if (stats.size > MAX_PLAYBACK_BYTES) {
            throw new Error(`Preview unavailable above 24 MB (${Math.round(stats.size / 1024 / 1024)} MB)`);
        }

        const ext = path.extname(resolvedPath).toLowerCase();
        const mime = AUDIO_MIME_TYPES[ext] || 'application/octet-stream';
        const buffer = await fs.promises.readFile(resolvedPath);
        if (buffer.length > MAX_PLAYBACK_BYTES) throw new Error('Preview grew beyond 24 MB');

        // Return as ArrayBuffer-friendly payload for the renderer
        return { success: true, mime, data: buffer };
    } catch (error) {
        console.error('❌ Failed to read audio file for playback:', error.message);
        return { success: false, error: error.message };
    }
});

// Handle ambient audio toggle from menu/preferences
ipcMain.on('toggle-ambient-audio', (event, enabled) => {
    const window = getMainWindow();
    if (window) {
        window.webContents.send('toggle-ambient-audio', enabled);
    }
});

// Get current settings for renderer
ipcMain.handle('get-settings', async () => {
    try {
        const preferencesManager = getPreferencesManager();
        await preferencesManager.whenReady();
        return preferencesManager.getSettings();
    } catch (error) {
        console.error('❌ Failed to get settings for renderer:', error);
        // Return defaults if there's an error
        const { DEFAULT_SETTINGS } = require('./src/shared/settings-schema');
        return DEFAULT_SETTINGS;
    }
});

const MAIN_SWITCHES = new Set(['mastering', 'compressing', 'echo', 'coverArt', 'metadata', 'renaming', 'printOnDrop']);
ipcMain.handle('set-main-switch', async (_event, name, enabled) => {
    if (!MAIN_SWITCHES.has(name) || typeof enabled !== 'boolean') {
        throw new Error('Invalid processing switch');
    }
    const preferencesManager = getPreferencesManager();
    await preferencesManager.whenReady();
    await preferencesManager.updateSetting(`processing.${name}`, enabled);
    return preferencesManager.getSettings();
});
ipcMain.handle('set-output-format', async (_event, format) => {
    if (!['source', 'mp3', 'wav', 'flac'].includes(format)) throw new Error('Invalid output format');
    const preferencesManager = getPreferencesManager();
    await preferencesManager.whenReady();
    await preferencesManager.updateSetting('output.format', format);
    return preferencesManager.getSettings();
});

// Tuning dials: Lunar Tape amount (0-100) and Level target loudness.
ipcMain.handle('set-tuning', async (_event, tuning = {}) => {
    const preferencesManager = getPreferencesManager();
    await preferencesManager.whenReady();
    const current = preferencesManager.getSettings();
    const amountRaw = Number(tuning?.amount ?? current.lunar?.amount ?? 100);
    const targetRaw = Number(tuning?.targetLufs ?? current.mastering?.targetLufs ?? -16);
    if (!Number.isFinite(amountRaw) || !Number.isFinite(targetRaw)) {
        throw new Error('Invalid tuning values');
    }
    const amount = Math.min(100, Math.max(0, Math.round(amountRaw)));
    const targetLufs = Math.min(-10, Math.max(-24, targetRaw));
    await preferencesManager.updateSettings({ lunar: { amount }, mastering: { targetLufs } });
    return preferencesManager.getSettings();
});

// Named switch recipes: the three ways in (sleeve, level, moon tape).
const PROCESSING_PRESETS = {
    sleeve: { compressing: false, mastering: false, coverArt: true, metadata: true, renaming: true },
    level: { compressing: false, mastering: true, coverArt: false, metadata: false, renaming: false },
    moonTape: { compressing: true, mastering: true, coverArt: true, metadata: true, renaming: true }
};
ipcMain.handle('apply-preset', async (_event, presetName) => {
    const preset = PROCESSING_PRESETS[presetName];
    if (!preset) throw new Error('Invalid preset');
    const preferencesManager = getPreferencesManager();
    await preferencesManager.whenReady();
    await preferencesManager.updateSettings({ processing: preset });
    return preferencesManager.getSettings();
});

// Human-readable description of tonight's lunar setting (or the pinned one).
function describeLunarSetting(settings) {
    const pinned = AudioProcessor.parsePinnedLunar(settings?.lunar?.pin);
    if (pinned) {
        return { pinned: true, label: pinned.settingLabel, description: pinned.description };
    }
    const live = LunarProcessor.getInfluencedParameters();
    return { pinned: false, label: live.settingLabel, description: live.description };
}
ipcMain.handle('get-lunar-info', async () => {
    const preferencesManager = getPreferencesManager();
    await preferencesManager.whenReady();
    return describeLunarSetting(preferencesManager.getSettings());
});
ipcMain.handle('set-lunar-pin', async (_event, pinned) => {
    if (typeof pinned !== 'boolean') throw new Error('Invalid pin state');
    const preferencesManager = getPreferencesManager();
    await preferencesManager.whenReady();
    if (pinned) {
        const snapshot = LunarProcessor.getInfluencedParameters();
        snapshot.pinnedAt = new Date().toISOString();
        await preferencesManager.updateSetting('lunar.pin', JSON.stringify(snapshot));
    } else {
        await preferencesManager.updateSetting('lunar.pin', '');
    }
    const settings = preferencesManager.getSettings();
    return { settings, lunar: describeLunarSetting(settings) };
});

// === Preferences IPC Handlers ===

/**
 * Handle preferences operation errors consistently
 * @param {string} operation - Description of the operation that failed
 * @param {Error} error - The error that occurred
 * @returns {{success: false, error: string}} Standardized error response
 */
function handlePreferencesError(operation, error) {
    console.error(`❌ Failed to ${operation}:`, error);
    return { success: false, error: error.message };
}

/**
 * Get current preferences settings
 * @returns {Promise<Object>} Current settings object
 */
ipcMain.handle('preferences-get-settings', async () => {
    try {
        const preferencesManager = getPreferencesManager();
        await preferencesManager.whenReady();
        return preferencesManager.getSettings();
    } catch (error) {
        console.error('❌ Failed to get settings:', error);
        throw error; // Let the renderer handle this critical error
    }
});

/**
 * Update a single preference setting
 * @param {Event} event - IPC event object
 * @param {string} settingPath - Dot-notation path to setting (e.g., 'processing.compressing')
 * @param {*} value - New value for the setting
 * @returns {Promise<{success: boolean, error?: string}>} Operation result
 */
ipcMain.handle('preferences-update-setting', async (event, settingPath, value) => {
    try {
        // Basic validation
        if (!settingPath || typeof settingPath !== 'string') {
            throw new Error('Invalid setting path');
        }
        
        const preferencesManager = getPreferencesManager();
        await preferencesManager.whenReady();
        await preferencesManager.updateSetting(settingPath, value);
        return { success: true };
    } catch (error) {
        return handlePreferencesError('update setting', error);
    }
});

/**
 * Update multiple preference settings
 * @param {Event} event - IPC event object
 * @param {Object} newSettings - Object containing multiple settings to update
 * @returns {Promise<{success: boolean, error?: string}>} Operation result
 */
ipcMain.handle('preferences-update-settings', async (event, newSettings) => {
    try {
        if (!newSettings || typeof newSettings !== 'object') {
            throw new Error('Invalid settings object');
        }
        
        const preferencesManager = getPreferencesManager();
        await preferencesManager.updateSettings(newSettings);
        return { success: true };
    } catch (error) {
        return handlePreferencesError('update multiple settings', error);
    }
});

/**
 * Native confirmation for the reset action; the renderer should not need a
 * browser dialog in a desktop app.
 */
ipcMain.handle('preferences-confirm-reset', async () => {
    const options = {
        type: 'warning',
        title: 'Restore default settings',
        message: 'Restore default settings?',
        detail: 'Audio files are never touched. Current switches, folder and metadata choices return to defaults.',
        buttons: ['Restore Defaults', 'Cancel'],
        defaultId: 1,
        cancelId: 1
    };
    const parent = preferencesWindow?.window && !preferencesWindow.window.isDestroyed()
        ? preferencesWindow.window
        : getMainWindow();
    const { response } = parent
        ? await dialog.showMessageBox(parent, options)
        : await dialog.showMessageBox(options);
    return response === 0;
});

/**
 * Reset all preferences to default values
 * @returns {Promise<{success: boolean, error?: string}>} Operation result
 */
ipcMain.handle('preferences-reset-defaults', async () => {
    try {
        const preferencesManager = getPreferencesManager();
        await preferencesManager.resetToDefaults();
        console.log('🔄 Preferences reset to defaults');
        return { success: true };
    } catch (error) {
        return handlePreferencesError('reset settings to defaults', error);
    }
});

/**
 * Export current preferences to a JSON object
 * @returns {Promise<{success: boolean, data?: Object, error?: string}>} Export result with data
 */
ipcMain.handle('preferences-export', async () => {
    try {
        const preferencesManager = getPreferencesManager();
        const exportData = await preferencesManager.exportSettings();
        return { success: true, data: exportData };
    } catch (error) {
        return handlePreferencesError('export settings', error);
    }
});

/**
 * Import preferences from a JSON object
 * @param {Event} event - IPC event object
 * @param {Object} importData - Settings data to import
 * @returns {Promise<{success: boolean, error?: string}>} Import result
 */
ipcMain.handle('preferences-import', async (event, importData) => {
    try {
        if (!importData || typeof importData !== 'object') {
            throw new Error('Invalid import data');
        }
        
        const preferencesManager = getPreferencesManager();
        await preferencesManager.importSettings(importData);
        console.log('📥 Settings imported successfully');
        return { success: true };
    } catch (error) {
        return handlePreferencesError('import settings', error);
    }
});

/**
 * Show native folder selection dialog for output directory
 * @returns {Promise<{success: boolean, path?: string, error?: string}>} Selected folder path
 */
ipcMain.handle('preferences-choose-output-folder', async () => {
    try {
        const dialogOptions = {
            properties: ['openDirectory'],
            title: 'Choose Output Folder for Processed Audio Files',
            defaultPath: path.join(app.getPath('documents'), 'HexbloopOutput')
        };
        const parent = getMainWindow();
        const result = parent
            ? await dialog.showOpenDialog(parent, dialogOptions)
            : await dialog.showOpenDialog(dialogOptions);
        
        if (!result.canceled && result.filePaths.length > 0) {
            const selectedPath = result.filePaths[0];
            
            // Validate folder is writable
            try {
                await fs.promises.access(selectedPath, fs.constants.W_OK);
            } catch (accessError) {
                console.error('❌ Selected folder is not writable:', selectedPath);
                return { 
                    success: false, 
                    error: 'Selected folder is read-only. Please choose a folder where you have write permissions.' 
                };
            }
            
            // Check available disk space (basic check)
            try {
                const stats = await fs.promises.stat(selectedPath);
                // Note: Node.js doesn't provide disk space info directly
                // This is a basic existence check
                if (!stats.isDirectory()) {
                    return { 
                        success: false, 
                        error: 'Selected path is not a directory.' 
                    };
                }
            } catch (statError) {
                return { 
                    success: false, 
                    error: 'Unable to access the selected folder.' 
                };
            }
            
            console.log('📁 Output folder selected and validated:', selectedPath);
            return { success: true, path: selectedPath };
        }
        
        return { success: false, error: 'No folder selected' };
    } catch (error) {
        return handlePreferencesError('choose output folder', error);
    }
});

/**
 * Close the preferences window
 * @returns {{success: boolean, error?: string}} Close operation result
 */
ipcMain.handle('preferences-close', () => {
    try {
        if (preferencesWindow && preferencesWindow.isOpen()) {
            preferencesWindow.close();
            console.log('Preferences window closed');
            return { success: true };
        }

        console.log('No preferences window found to close');
        return { success: false, error: 'No preferences window found' };
    } catch (error) {
        return handlePreferencesError('close preferences window', error);
    }
});

// === Startup & Dependencies ===
const binaries = require('./src/binary-resolver');

async function checkDependencies() {
    // Use the binary resolver which checks bundled first, then system PATH
    binaries.logStatus();

    const results = {
        ffmpeg: !!binaries.ffmpeg.path,
        sox: !!binaries.sox.path
    };

    // Store results globally for the audio processor to check
    global.availableDependencies = results;

    // Log summary
    if (!results.sox && !results.ffmpeg) {
        console.log('⚠️ WARNING: Neither sox nor ffmpeg found. Audio processing will fail.');
        console.log('Run "npm run vendor:setup" to download bundled binaries,');
        console.log('or install with: brew install sox ffmpeg');
    } else if (!results.ffmpeg) {
        console.log('⚠️ FFmpeg not found. Using sox fallback (lower quality mastering)');
    } else if (!results.sox) {
        console.log('ℹ️ Sox not found - FFmpeg will handle all processing (this is fine!)');
    }

    return results;
}

// === Error Handling ===
process.on('uncaughtException', (error) => {
    console.error('🚨 Uncaught Exception:', error);
});

process.on('unhandledRejection', (reason, promise) => {
    console.error('🚨 Unhandled Rejection at:', promise, 'reason:', reason);
});
// Auto-reload a crashed renderer, but cap retries so a renderer that
// crashes on load can't spin in an infinite reload loop
let rendererReloads = 0;
let rendererReloadResetTimer = null;
app.on('render-process-gone', (event, webContents, details) => {
    console.error('🚨 Renderer process gone:', details);
    if (details.reason !== 'crashed' && details.reason !== 'oom') return;

    if (rendererReloads >= 3) {
        console.error('🛑 Renderer crashed repeatedly — not reloading again.');
        return;
    }
    rendererReloads++;
    console.log(`🔄 Attempting to reload (${rendererReloads}/3)...`);
    try {
        webContents.reload();
    } catch (e) {
        console.error('Reload failed:', e.message);
    }

    // If it stays up for 30s, treat it as recovered and reset the counter
    clearTimeout(rendererReloadResetTimer);
    rendererReloadResetTimer = setTimeout(() => { rendererReloads = 0; }, 30000);
});

// === Startup ===
console.log('🔥 HEXBLOOP ELECTRON - CHAOS MAGIC AUDIO ENGINE 🔥');
console.log('Checking audio processing dependencies...');
checkDependencies();
console.log('Ready to process some mystical audio! 🤘');
