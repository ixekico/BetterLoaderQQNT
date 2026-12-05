// One implementation for CommonJS main/preload and browser ESM wrappers.
(function (root) {
    class EventRuntime {
        constructor(report = (error, context) => console.error('[BetterLoader]', context, error.message)) {
            this.events = new Map();
            this.plugins = new Map();
            this.registrations = new Map();
            this.report = report;
        }
        registerPlugin(plugin, exports) {
            const slug = plugin.manifest.slug;
            if (this.plugins.has(slug)) throw new Error(`插件重复注册：${slug}`);
            const cleanups = new Set();
            this.plugins.set(slug, { plugin, cleanups });
            for (const [name, fn] of Object.entries(exports || {})) {
                if (typeof fn !== 'function' || !name.startsWith('on')) continue;
                if (!this.events.has(name)) this.events.set(name, []);
                const handler = { plugin, fn };
                this.events.get(name).push(handler);
                this.registrations.get(name)?.(plugin, fn);
            }
            return fn => { cleanups.add(fn); return () => cleanups.delete(fn); };
        }
        triggerHooks(name, args = []) {
            const handlers = this.events.get(name);
            if (!handlers) return;
            for (const handler of handlers) this.invoke(handler, name, args);
        }
        observeHooks(name, register) {
            this.registrations.set(name, register);
            for (const {plugin, fn} of this.events.get(name) || []) register(plugin, fn);
            return () => {
                if (this.registrations.get(name) === register) this.registrations.delete(name);
            };
        }
        invoke({ plugin, fn }, name, args) {
            const failed = error => this.report(error instanceof Error ? error : new Error(error?.message || String(error)), { slug: plugin.manifest.slug, hook: name });
            try {
                const result = fn(...(typeof args === 'function' ? args(plugin) : args));
                if (result && typeof result.then === 'function') Promise.resolve(result).catch(failed);
            } catch (error) { failed(error); }
        }
        dispose(slug) {
            const entry = this.plugins.get(slug);
            if (!entry) return;
            for (const cleanup of entry.cleanups) {
                try { cleanup(); } catch (error) { this.report(error, { slug, hook: 'cleanup' }); }
            }
            for (const [name, handlers] of this.events) {
                const remaining = handlers.filter(item => item.plugin.manifest.slug !== slug);
                if (remaining.length) this.events.set(name, remaining); else this.events.delete(name);
            }
            this.plugins.delete(slug);
        }
        disposeAll() { for (const slug of this.plugins.keys()) this.dispose(slug); this.registrations.clear(); }
    }
    if (typeof module === 'object' && module.exports) module.exports = { EventRuntime };
    else root[Symbol.for('BetterLoader.EventRuntime')] = EventRuntime;
})(globalThis);
