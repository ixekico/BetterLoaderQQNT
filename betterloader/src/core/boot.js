const path = require('node:path');
const { atomicWrite } = require('./atomic-json.js');
function pluginStatus(plugin) {
    return {
        slug: plugin.manifest.slug,
        version: plugin.manifest.version,
        status: plugin.status,
        disabled: !!plugin.disabled,
        incompatible: !!plugin.incompatible,
        reason: plugin.reason || '',
        runtimeErrors: Array.isArray(plugin.runtimeErrors) ? plugin.runtimeErrors.slice(-5) : []
    };
}
function writeBootReport(profile, { qqnt, safeMode, pluginDiscoveryDeferred, metrics, plugins, diagnostics, pid = process.pid }) {
    const report = {
        schemaVersion: 1,
        time: new Date().toISOString(),
        pid,
        platform: process.platform,
        qqnt,
        safeMode: safeMode === true,
        metrics: metrics || null,
        ...(pluginDiscoveryDeferred && { pluginDiscoveryDeferred: true }),
        plugins: Object.values(plugins || {}).map(pluginStatus),
        diagnostics: (diagnostics || []).slice(-100)
    };
    atomicWrite(path.join(profile, '.betterloader', 'boot.json'), report);
    return report;
}
module.exports = { writeBootReport, pluginStatus };
