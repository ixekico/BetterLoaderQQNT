const { contextBridge } = require("electron");
const { Runtime } = require("./preload/runtime.js");

const failed = new Set();
for (const slug of LiteLoader.pluginOrder) {
    const plugin = LiteLoader.plugins[slug];
    if (plugin.disabled || plugin.incompatible) continue;
    if ((plugin.manifest.dependencies || []).some(slug => failed.has(slug))) { failed.add(plugin.manifest.slug); continue; }
    if (!plugin.path.injects.preload) continue;
    try { Runtime.registerPlugin(plugin, require(plugin.path.injects.preload)); }
    catch (error) { failed.add(plugin.manifest.slug); LiteLoader.api.diagnostics.report(plugin.manifest.slug, 'preload', error.message).catch(console.error); }
}

contextBridge.executeInMainWorld({
    func: (module, failed) => { import(module).then(({ start }) => start(failed)).catch(console.error); return true; },
    args: ["local://root/src/renderer.js", [...failed]]
});
