/**
 * @fileoverview Secure IPC bridge for Hexbloop
 * @author Hexbloop Audio Labs
 * @description Preload script providing secure IPC communication
 */

const { contextBridge, ipcRenderer, webUtils } = require('electron');

// Expose protected methods that allow the renderer process to use the ipcRenderer without exposing the entire object
contextBridge.exposeInMainWorld('electronAPI', {
    processAudio: (filePaths) => ipcRenderer.invoke('process-audio', filePaths),
    selectFiles: () => ipcRenderer.invoke('select-files'),
    selectFolders: () => ipcRenderer.invoke('select-folders'),
    openOutput: () => ipcRenderer.invoke('open-output'),
    selectPreviewPair: (original, processed) => ipcRenderer.invoke('select-preview-pair', original, processed),
    openPreferences: () => ipcRenderer.invoke('open-preferences'),
    getSettings: () => ipcRenderer.invoke('get-settings'),
    setMainSwitch: (name, enabled) => ipcRenderer.invoke('set-main-switch', name, enabled),
    setOutputFormat: (format) => ipcRenderer.invoke('set-output-format', format),
    applyPreset: (name) => ipcRenderer.invoke('apply-preset', name),
    getLunarInfo: () => ipcRenderer.invoke('get-lunar-info'),
    setLunarPin: (pinned) => ipcRenderer.invoke('set-lunar-pin', pinned),
    setTuning: (tuning) => ipcRenderer.invoke('set-tuning', tuning),
    auditionAudio: (filePaths) => ipcRenderer.invoke('audition-audio', filePaths),
    onSettingsChanged: (callback) => ipcRenderer.on('settings-changed', (_event, settings) => callback(settings)),

    // Read an audio file's bytes so the renderer can A/B play it via a Blob URL
    // (webSecurity + CSP block <audio> from loading file:// paths directly)
    readAudioFile: (filePath) => ipcRenderer.invoke('read-audio-file', filePath),

    // New method for getting file paths from dropped files (Electron v32+ compatible)
    getFilePathsFromFiles: (files) => {
        return files.map(file => webUtils.getPathForFile(file));
    },

    // Event listeners for progress updates
    onProcessingProgress: (callback) => ipcRenderer.on('processing-progress', callback),
    onFileDropped: (callback) => ipcRenderer.on('file-dropped', callback),
    onAmbientToggle: (callback) => ipcRenderer.on('toggle-ambient-audio', callback),
    removeAllListeners: (channel) => ipcRenderer.removeAllListeners(channel)
});

console.log('⚡ Preload script loaded - IPC bridge ready!');
