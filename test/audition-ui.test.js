const assert = require('assert');
const path = require('path');
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 920, height: 690 } });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    const settings = {
      processing: { mastering: true, compressing: true, echo: false, coverArt: true, metadata: true, renaming: true, printOnDrop: false },
      lunar: { pin: '', amount: 100 }, mastering: { targetLufs: -16 },
      output: { format: 'source', sampleRate: 0 }, ui: { outputFolder: '/Music/Bloops', ambientAudio: false }
    };
    window.__calls = { audition: 0, process: 0, tuning: [], switches: [] };
    window.electronAPI = {
      getSettings: async () => structuredClone(settings),
      setOutputFormat: async format => { settings.output.format = format; return settings; },
      setMainSwitch: async (name, value) => { window.__calls.switches.push([name, value]); settings.processing[name] = value; return structuredClone(settings); },
      applyPreset: async () => structuredClone(settings),
      setTuning: async tuning => { window.__calls.tuning.push(tuning); settings.lunar.amount = tuning.amount; settings.mastering.targetLufs = tuning.targetLufs; return structuredClone(settings); },
      getLunarInfo: async () => ({ pinned: false, label: 'Waning Crescent · muffled warmth' }),
      setLunarPin: async () => ({ settings: structuredClone(settings), lunar: { pinned: false, label: 'Waning Crescent · muffled warmth' } }),
      onSettingsChanged() {}, onProcessingProgress() {}, onFileDropped() {}, onAmbientToggle() {},
      auditionAudio: async paths => { window.__calls.audition++; return { success: true, audition: true, originalFile: '/tmp/a.wav', outputFile: '/tmp/b.wav', fileName: 'one.wav', totalFiles: paths.length, excerptSeconds: 10, measured: { integratedLufs: -15.2, truePeakDbtp: -1.6 }, targetLufs: -16, matchGainDb: { original: -0.6, processed: 0 } }; },
      processAudio: async paths => { window.__calls.process++; return paths.map((p, i) => ({ success: true, originalFile: p, outputFile: '/out/' + i + '.wav', measured: { integratedLufs: -15.4, truePeakDbtp: -1.8 }, targetLufs: settings.mastering.targetLufs })); },
      selectPreviewPair: async () => true,
      readAudioFile: async () => ({ success: true, mime: 'audio/wav', data: new Uint8Array([82,73,70,70]) }),
      selectFiles: async () => [], selectFolders: async () => [], openOutput: async () => true,
      getFilePathsFromFiles: entries => entries.map(e => e.name), openPreferences: async () => {}
    };
  });
  await page.goto('file://' + path.resolve(__dirname, '../src/renderer/index.html'));
  await page.waitForFunction(() => Boolean(window.hexbloopMystic?.currentSettings));
  await page.evaluate(() => { window.hexbloopMystic.abAudio.play = async () => {}; window.hexbloopMystic.abAudio.pause = () => {}; });
  await page.evaluate(async () => { await window.hexbloopMystic.processFiles(['/in/one.wav','/in/two.wav','/in/three.wav']); });
  assert.strictEqual(await page.evaluate(() => window.__calls.audition), 1);
  assert.strictEqual(await page.locator('#receiptSummary').textContent(), 'Audition · 10s loop');
  assert.strictEqual(await page.locator('#printBatchBtn').isVisible(), true);
  assert.strictEqual(await page.locator('#printBatchBtn').textContent(), 'Print 3 tracks');
  assert.strictEqual(await page.locator('#measuredReadout').isVisible(), true);
  const measuredText = await page.locator('#measuredReadout').textContent();
  assert(measuredText.includes('Measured from the finished file: -15.2 LUFS'));
  assert(measuredText.includes('true peak -1.6 dBTP'));
  assert(measuredText.includes('target -16 LUFS'));
  assert.strictEqual(await page.locator('#hexBatchStamp').isVisible(), true);
  assert((await page.locator('#hexBatchStamp').textContent()).includes('Audition'));
  assert.strictEqual(await page.locator('.app-container').evaluate(el => el.classList.contains('is-audition')), true);
  assert.strictEqual(await page.locator('#lunarRow').isVisible(), true);

  // Open tuning, change amount -> re-audition
  await page.locator('#tuningToggle').click();
  assert.strictEqual(await page.locator('#tuningPanel').isVisible(), true);
  await page.locator('#lunarAmount').evaluate(el => { el.value = '60'; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.waitForFunction(() => window.__calls.tuning.length === 1);
  await page.waitForFunction(() => window.__calls.audition === 2);
  assert.deepStrictEqual(await page.evaluate(() => window.__calls.tuning[0]), { amount: 60, targetLufs: -16 });
  await page.waitForFunction(() => document.getElementById('receiptSummary').textContent === 'Audition · 10s loop');
  await page.waitForFunction(() => !window.hexbloopMystic.isProcessing);
  await page.screenshot({ path: path.join(require('os').tmpdir(), 'hexbloop-audition-test.png') });

  // Print whole batch
  await page.locator('#printBatchBtn').click();
  await page.waitForFunction(() => window.__calls.process === 1);
  await page.waitForFunction(() => document.getElementById('receiptSummary').textContent === '3 ready');
  assert.strictEqual(await page.locator('#printBatchBtn').isHidden(), true);
  assert.strictEqual(await page.locator('.app-container').evaluate(el => el.classList.contains('is-audition')), false);
  assert((await page.locator('#hexBatchStamp').textContent()).includes('3'));
  assert((await page.locator('#hexBatchStamp').textContent()).includes('tracks finished'));
  assert.strictEqual(await page.locator('#lunarRow').isHidden(), true);

  // Print on drop skips audition next time
  await page.evaluate(() => { document.querySelector('.app-container').classList.remove('has-receipt'); });
  await page.locator('#tuningToggle').click();
  await page.locator('#printOnDrop').check();
  await page.waitForFunction(() => window.__calls.switches.some(s => s[0] === 'printOnDrop' && s[1] === true));
  await page.evaluate(async () => { await window.hexbloopMystic.processFiles(['/in/one.wav']); });
  assert.strictEqual(await page.evaluate(() => window.__calls.audition), 2); // direct print skips audition
  assert.strictEqual(await page.evaluate(() => window.__calls.process), 2);
  assert.deepStrictEqual(errors, []);
  console.log('Audition UI flow pass:', measuredText);
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
