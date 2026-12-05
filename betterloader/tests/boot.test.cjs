const { test } = require('node:test'); const assert = require('node:assert/strict'); const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const { writeBootReport } = require('../src/core/boot.js');
test('boot report contains only bounded operational data', t => {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-boot-')); t.after(() => fs.rmSync(profile, { recursive: true, force: true }));
    const report = writeBootReport(profile, { qqnt: '9.9.23-42086', safeMode: false, metrics: { initializationMs: 3 }, plugins: { demo: { manifest: { slug: 'demo', version: '1.0.0' }, status: 'ready', disabled: false, incompatible: false, reason: '', runtimeErrors: ['x'] } }, diagnostics: Array.from({ length: 150 }, (_, i) => ({ source: `s${i}`, message: 'm' })) });
    assert.equal(report.schemaVersion, 1); assert.equal(report.diagnostics.length, 100); assert.equal(report.plugins[0].runtimeErrors.length, 1);
    const saved = JSON.parse(fs.readFileSync(path.join(profile, '.betterloader/boot.json'))); assert.deepEqual(saved, report);
    assert.equal(JSON.stringify(saved).includes('chat'), false);
});
