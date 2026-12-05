const path = require('node:path');
const { phases } = require('./manifest.js');

function planPlugins(found, { platform, dataRoot, disabled = [], enabled = true, safeMode = false }) {
    const records = new Map(), owners = new Map(), duplicate = new Set(), off = new Set(disabled);
    for (const { path: directory, manifest } of found) {
        const { slug } = manifest;
        const key = slug.toLowerCase();
        if (owners.has(key)) { duplicate.add(owners.get(key)); duplicate.add(slug); }
        else owners.set(key, slug);
        if (records.has(slug)) continue;
        const incompatible = !manifest.platform.includes(platform);
        const disabled = safeMode || !enabled || off.has(slug);
        records.set(slug, {
            manifest, incompatible, disabled,
            status: incompatible ? 'incompatible' : disabled ? 'disabled' : 'ready',
            reason: incompatible ? '不支持当前平台' : safeMode ? '安全模式' : !enabled ? '已关闭全局加载' : disabled ? '已禁用' : '',
            path: {
                plugin: directory, data: path.join(dataRoot, slug),
                injects: Object.fromEntries(phases.map(kind => [kind, manifest.injects?.[kind] ? path.join(directory, manifest.injects[kind]) : null]))
            }
        });
    }
    const dependencies = new Map(), dependents = new Map();
    for (const [slug, plugin] of records) { dependencies.set(slug, plugin.manifest.dependencies || []); dependents.set(slug, []); }
    for (const [slug, deps] of dependencies) for (const dep of deps) dependents.get(dep)?.push(slug);
    const block = (slug, reason) => {
        const plugin = records.get(slug);
        if (plugin.status === 'ready') Object.assign(plugin, { status: 'blocked', disabled: true, reason });
    };
    for (const slug of duplicate) block(slug, '存在重复插件标识，请保留一个目录');

    // Iterative DFS: dependencies finish first. Neither call-stack depth nor a
    // copied ancestor array grows with every edge in a long dependency chain.
    const rank = slug => slug === 'custom_css' ? 2 : records.get(slug).manifest.type === 'theme' ? 0 : 1;
    const seeds = [...records.keys()].sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0));
    const seen = new Set(), order = [];
    for (const seed of seeds) {
        if (seen.has(seed)) continue;
        seen.add(seed);
        const stack = [{ slug: seed, next: 0 }];
        while (stack.length) {
            const frame = stack[stack.length - 1], deps = dependencies.get(frame.slug);
            if (frame.next === deps.length) { order.push(frame.slug); stack.pop(); continue; }
            const dep = deps[frame.next++];
            if (records.has(dep) && !seen.has(dep)) { seen.add(dep); stack.push({ slug: dep, next: 0 }); }
        }
    }

    // Reverse traversal in decreasing finish order yields strongly connected
    // components. Mark actual cycle members before diagnosing their dependents.
    seen.clear();
    for (let index = order.length - 1; index >= 0; index--) {
        const root = order[index];
        if (seen.has(root)) continue;
        const stack = [root], component = [];
        seen.add(root);
        while (stack.length) {
            const member = stack.pop(); component.push(member);
            for (const next of dependents.get(member)) if (!seen.has(next)) { seen.add(next); stack.push(next); }
        }
        if (component.length > 1 || dependencies.get(root).includes(root)) {
            const reason = '循环依赖：' + component.slice(0, 8).join('、') + (component.length > 8 ? ` 等 ${component.length} 项` : '');
            for (const member of component) block(member, reason);
        }
    }
    for (const slug of order) {
        if (records.get(slug).status !== 'ready') continue;
        const failed = dependencies.get(slug).find(dep => records.get(dep)?.status !== 'ready');
        if (failed !== undefined) block(slug, records.has(failed) ? `依赖不可用：${failed}` : `缺少依赖：${failed}`);
    }
    // Keep the lookup used by v4 plugins. Integer-like slugs are re-ordered by
    // Object.keys(), so all three runtime phases use this explicit order.
    return { plugins: Object.fromEntries(order.map(slug => [slug, records.get(slug)])), order };
}

function resolvePlugins(found, options) { return planPlugins(found, options).plugins; }
module.exports = { planPlugins, resolvePlugins };
