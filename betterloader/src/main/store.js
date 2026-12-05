const path = require('node:path');
const fs = require('node:fs');
const { ConfigStore } = require('../core/config.js');
const { PluginInstaller } = require('../core/installer.js');
const { planPlugins } = require('../core/plugins.js');
const { scanPlugins } = require('../core/manifest.js');
const { assertSlug, assertRealInside } = require('../core/paths.js');
const defaults = require('../common/static/config.json');

function createProfileStore(paths, report) {
    const profile = path.resolve(paths.profile);
    fs.mkdirSync(profile, { recursive: true });
    const data = assertRealInside(profile, paths.data);
    const plugins = assertRealInside(profile, paths.plugins);
    const state = assertRealInside(profile, path.join(paths.profile, '.betterloader'));
    const config = new ConfigStore(data);
    const installer = new PluginInstaller({ plugins, data, state });

    function readCoreConfig() {
        const value = config.read('LiteLoader', defaults);
        if (typeof value.enable_plugins !== 'boolean' || !Array.isArray(value.disabled_plugins) ||
            value.disabled_plugins.some(slug => typeof slug !== 'string')) {
            throw new Error('框架配置类型错误，已进入禁用插件状态，原文件保留');
        }
        return value;
    }

    function coreConfig() {
        try { return readCoreConfig(); }
        catch (error) {
            report(error, 'config');
            return { ...defaults, enable_plugins: false };
        }
    }

    function setEnabled(slug, enabled) {
        assertSlug(slug);
        if (typeof enabled !== 'boolean') throw new Error('enabled 必须为布尔值');
        const current = readCoreConfig();
        const disabled = new Set(current.disabled_plugins);
        if (enabled) disabled.delete(slug); else disabled.add(slug);
        return config.write('LiteLoader', { ...current, disabled_plugins: [...disabled] });
    }

    function plan(found, platform, safeMode, current) {
        return planPlugins(found, {
            platform, dataRoot: data, safeMode,
            disabled: current.disabled_plugins, enabled: current.enable_plugins
        });
    }

    function scan() {
        const { found, errors } = scanPlugins(plugins, { within: profile });
        for (const error of errors) report(new Error(error.message), `scan:${error.directory}`);
        return found;
    }
    function discover(platform, safeMode, current) {
        return plan(scan(), platform, safeMode, current);
    }
    let loadDeferredInventory;
    function windowReload(running, platform, safeMode, confirmed) {
        if (safeMode) throw new Error('安全模式下已暂停插件重载。');
        const config = readCoreConfig();
        const { pending } = installer.read();
        const fingerprint = JSON.stringify([config.enable_plugins, config.disabled_plugins, pending]);
        if (confirmed !== undefined && confirmed !== fingerprint) throw new Error('插件变更已更新，请重新确认重载。');
        const found = scan();
        const installed = new Map(found.map(plugin => [plugin.manifest.slug, plugin.manifest]));
        const restart = new Set();
        const incoming = [];
        for (const [slug, op] of Object.entries(pending)) {
            if (op.phase || op.data) { restart.add(slug); continue; }
            const source = installer.pendingSource(slug, op);
            if (running[slug]?.manifest.injects?.main || source?.manifest.injects?.main ||
                installed.get(slug)?.injects?.main) restart.add(slug);
            if (source) incoming.push(source);
        }
        const projected = plan([...found.filter(p => !Object.hasOwn(pending, p.manifest.slug)), ...incoming], platform, false, config);
        const changed = new Set(Object.keys(pending));
        for (const slug of projected.order) {
            const next = projected.plugins[slug];
            if (running[slug]?.status !== next.status || next.manifest.dependencies?.some(dep => changed.has(dep))) changed.add(slug);
            if (changed.has(slug) && next.status === 'ready' && next.path.injects.main) restart.add(slug);
        }
        for (const slug of new Set([...Object.keys(running), ...projected.order])) {
            const prev = running[slug], next = projected.plugins[slug];
            // A failed main entry may already have installed process-level listeners.
            const oldMain = (prev?.status === 'ready' || prev?.status === 'error') && prev.path.injects.main;
            const newMain = next?.status === 'ready' && next.path.injects.main;
            if ((oldMain || newMain) && (oldMain !== newMain || prev?.status !== next?.status ||
                prev?.manifest.version !== next?.manifest.version ||
                JSON.stringify(prev?.manifest.dependencies || []) !== JSON.stringify(next?.manifest.dependencies || []))) restart.add(slug);
        }
        if (restart.size) return { restartRequired: [...restart].map(slug => running[slug]?.manifest.name || projected.plugins[slug]?.manifest.name || slug) };
        if (confirmed === undefined) return { fingerprint };
        let result = projected;
        let remaining = [];
        if (Object.keys(pending).length) {
            remaining = Object.keys(installer.applyPending().pending);
            result = discover(platform, false, config);
        }
        for (const slug of result.order) {
            const prev = running[slug];
            if (prev?.status === 'ready' && prev.path.injects.main) result.plugins[slug] = prev;
        }
        loadDeferredInventory = undefined;
        return { ...result, remaining };
    }
    return {
        coreConfig, setEnabled, windowReload,
        setGlobalEnabled(enabled) {
            if (typeof enabled !== 'boolean') throw new Error('enabled 必须为布尔值');
            return config.write('LiteLoader', { ...readCoreConfig(), enable_plugins: enabled });
        },
        getPluginConfig: config.read.bind(config),
        setPluginConfig: config.write.bind(config),
        setPluginConfigAsync: config.writeAsync.bind(config),
        // The v4 second argument means undo disabling.
        disablePlugin: (slug, undone = false) => setEnabled(slug, undone),
        async installPlugin(file) { await installer.stage(file); return true; },
        stagePlugin: file => installer.stage(file),
        stageMarketPlugin: packages => installer.prepare(packages),
        deletePlugin(slug, flags = [true, false]) {
            if (!Array.isArray(flags) || flags.length !== 2 || flags.some(value => typeof value !== 'boolean')) {
                throw new Error('删除选项必须为 [插件, 数据]');
            }
            return flags.some(Boolean) ? installer.remove(slug, { plugin: flags[0], data: flags[1] }) : installer.cancel(slug);
        },
        applyPending: () => installer.applyPending(),
        operations: () => installer.read(),
        rollback: slug => installer.rollback(slug),
        cancel: slug => installer.cancel(slug),
        plan(platform, safeMode) {
            const current = coreConfig();
            if (current.enable_plugins) {
                loadDeferredInventory = undefined;
                return discover(platform, safeMode, current);
            }
            // A preference change takes effect at restart. Keep the boot policy
            // for this inventory even if the user enables loading before opening Settings.
            let inventory;
            loadDeferredInventory = () => inventory ??= discover(platform, safeMode, current);
            return { plugins: {}, order: [], pluginDiscoveryDeferred: true };
        },
        getDeferredInventory: () => loadDeferredInventory?.()
    };
}

module.exports = { createProfileStore };
