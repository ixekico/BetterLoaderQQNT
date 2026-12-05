import "./renderer/components/renderer.js";
import { resourceURL } from './renderer/plugin-ui.js';
import "./renderer/triggers/renderer.js";
import { installHook } from "./renderer/hook.js"
import { Runtime } from "./renderer/runtime.js"

export async function start(failedPreloads) {
    const failed = new Set(failedPreloads);
    let watchingVue = false;
    for (const slug of LiteLoader.pluginOrder) {
        const plugin = LiteLoader.plugins[slug];
        if (failed.has(slug) || plugin.disabled || plugin.incompatible) continue;
        if ((plugin.manifest.dependencies || []).some(dep => failed.has(dep))) { failed.add(slug); continue; }
        if (!plugin.path.injects.renderer) continue;
        try {
            const hooks = await import(resourceURL(plugin.path.injects.renderer));
            Runtime.registerPlugin(plugin, hooks);
            if (!watchingVue && (typeof hooks.onVueComponentMount === 'function' || typeof hooks.onVueComponentUnmount === 'function')) { installHook(); watchingVue = true; }
        }
        catch (error) { failed.add(slug); LiteLoader.api.diagnostics.report(slug, 'renderer', error.message).catch(console.error); }
    }
}
