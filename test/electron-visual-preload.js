const { contextBridge } = require('electron');
const settings = {
    processing: { compressing: true, echo: false, mastering: true, coverArt: true, metadata: true, renaming: true },
    output: { format: 'mp3', sampleRate: 0, mp3Bitrate: 192 },
    ui: { outputFolder: '/Documents/HexbloopOutput', ambientAudio: false },
    lunar: { pin: '' }
};
const lunar = { pinned: false, label: 'Waning Crescent · muffled warmth', description: 'Waning Crescent deep_night processing (fading)' };
contextBridge.exposeInMainWorld('electronAPI', {
    getSettings: async () => settings,
    onSettingsChanged() {}, onProcessingProgress() {}, onFileDropped() {}, onAmbientToggle() {},
    setMainSwitch: async (name, enabled) => { settings.processing[name] = enabled; return settings; },
    setOutputFormat: async format => { settings.output.format = format; return settings; },
    applyPreset: async preset => {
        const presets = {
            sleeve: { compressing: false, mastering: false, coverArt: true, metadata: true, renaming: true },
            level: { compressing: false, mastering: true, coverArt: false, metadata: false, renaming: false },
            moonTape: { compressing: true, mastering: true, coverArt: true, metadata: true, renaming: true }
        };
        Object.assign(settings.processing, presets[preset] || {});
        return settings;
    },
    getLunarInfo: async () => (settings.lunar.pin ? { ...lunar, pinned: true } : lunar),
    setLunarPin: async pinned => {
        settings.lunar.pin = pinned ? JSON.stringify({ settingLabel: lunar.label }) : '';
        return { settings, lunar: { ...lunar, pinned } };
    },
    processAudio: async () => [
        ...Array.from({ length: 28 }, (_, index) => ({ success: true,
            originalFile: `/test/track-${index}.wav`, outputFile: `/output/track-${index}.wav` })),
        { success: false, originalFile: '/test/broken.wav', error: 'Decoder unavailable' },
        { success: false, skipped: true, fileName: 'shortcut.wav', reason: 'Symlink not followed' }
    ],
    selectPreviewPair: async () => true,
    readAudioFile: async () => ({ success: false, error: 'Preview unavailable · Open Output' }),
    selectFiles: async () => [], selectFolders: async () => [], openOutput: async () => true,
    getFilePathsFromFiles: () => [], openPreferences: async () => {}
});
