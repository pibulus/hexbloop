/** Capture a clean Hexbloop drop-window screenshot for hexbloop.app /uses. */
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

app.commandLine.appendSwitch('force-device-scale-factor', '2');
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'hexbloop-site-shot-'));
app.setPath('userData', userData);
app.on('before-quit', () => fs.rmSync(userData, { recursive: true, force: true }));

app.whenReady().then(async () => {
    const root = path.join(__dirname, '..');
    const outputPath = process.argv[2] || path.join(os.tmpdir(), 'hexbloop-drop.png');
    const window = new BrowserWindow({
        width: 920, height: 690, useContentSize: true, show: false,
        titleBarStyle: 'hiddenInset', backgroundColor: '#0D0D1A',
        webPreferences: {
            preload: path.join(root, 'test', 'electron-visual-preload.js'),
            nodeIntegration: false, contextIsolation: true, offscreen: true
        }
    });
    await window.loadFile(path.join(root, 'src/renderer/index.html'));
    await window.webContents.executeJavaScript(`new Promise(resolve =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 600))))`);
    const layout = await window.webContents.executeJavaScript(`(() => {
        const box = selector => { const el = document.querySelector(selector);
            if (!el) return null; const r = el.getBoundingClientRect();
            return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; };
        return {
            viewport: { width: innerWidth, height: innerHeight },
            topHud: box('#topHUD'), lunar: box('#lunarRow'), presets: box('#presetRow'),
            hex: box('#hexOuter'), idle: box('#idleState'), hint: box('#firstRunHint'),
            lunarText: document.getElementById('lunarLabel')?.textContent,
            lunarRowsHidden: getComputedStyle(document.getElementById('presetRow')).display
        };
    })()`);
    console.log(JSON.stringify(layout, null, 2));
    const image = await window.webContents.capturePage();
    if (image.isEmpty()) throw new Error('Empty capture');
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, image.toPNG());
    console.log(`Wrote ${outputPath} (${image.getSize().width}x${image.getSize().height})`);
    window.close();
    app.quit();
}).catch(error => { console.error(error); app.exit(1); });
