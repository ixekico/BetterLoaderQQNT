const path = require('node:path');
const { writeBootReport } = require('./core/boot.js');
const started = performance.now();
const safeMode = process.env.BETTERLOADER_SAFE_MODE === '1';
try {
    const { report, store } = require('./main/api.js');
    const { Runtime } = require('./main/runtime.js');
    if (!safeMode) {
        try { store.applyPending(); } catch (error) { report(error, 'transactions'); }
    }
    require('./main/hook.js').installHook();
    const { plugins, order, pluginDiscoveryDeferred } = store.plan(process.platform, safeMode);
    LiteLoader.plugins = plugins;
    LiteLoader.pluginOrder = order;
    for (const slug of LiteLoader.pluginOrder) {
        const plugin = LiteLoader.plugins[slug];
        if (plugin.disabled || plugin.incompatible) continue;
        const unavailable = (plugin.manifest.dependencies || []).find(slug => LiteLoader.plugins[slug]?.disabled);
        if (unavailable) { plugin.disabled = true; plugin.status = 'blocked'; plugin.reason = `依赖加载失败：${unavailable}`; continue; }
        if (!plugin.path.injects.main) continue;
        try { Runtime.registerPlugin(plugin, require(plugin.path.injects.main)); }
        catch (error) { plugin.disabled = true; plugin.status = 'error'; plugin.reason = error.message; report(error, plugin.manifest.slug); }
    }
    LiteLoader.metrics = { initializationMs: performance.now() - started };
    writeBootReport(LiteLoader.path.profile, { qqnt: LiteLoader.versions.qqnt, safeMode, pluginDiscoveryDeferred, metrics: LiteLoader.metrics, plugins: LiteLoader.plugins, diagnostics: LiteLoader.api.diagnostics.list() });
} catch (error) {
    console.error('[BetterLoader:startup]', error);
    try {
        const profile = process.env.LITELOADERQQNT_PROFILE;
        if (profile) writeBootReport(profile, { qqnt: 'unknown', safeMode, metrics: { initializationMs: performance.now() - started }, plugins: {}, diagnostics: [{ source: 'startup', message: error.message, time: new Date().toISOString() }] });
    } catch (reportError) { console.error('[BetterLoader:boot-report]', reportError); }
}
if (!globalThis.qwqnt) {
    const key = Symbol.for('BetterLoader.host.main');
    const main = globalThis[key] || './application.asar/app_launcher/index.js';
    delete globalThis[key];
    require(path.join(process.resourcesPath, 'app', main));
    setImmediate(() => { if (globalThis.launcher?.installPathPkgJson) globalThis.launcher.installPathPkgJson.main = main; });
}
