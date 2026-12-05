const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { unpackPlugin } = require('./plugin-package.js');
const { atomicWrite } = require('./atomic-json.js');
const { assertPluginSlug: assertSlug, assertRealInside, safeRelative } = require('./paths.js');
const { readManifest, scanPlugins } = require('./manifest.js');

class PluginInstaller {
    constructor({ plugins, data, state }) {
        this.plugins = path.resolve(plugins); this.data = path.resolve(data); this.root = path.resolve(state);
        for (const folder of [this.plugins, this.data, this.root]) fs.mkdirSync(folder, { recursive: true });
        for (const folder of ['staging', 'backups']) fs.mkdirSync(assertRealInside(this.root, path.join(this.root, folder)), { recursive: true });
        this.file = assertRealInside(this.root, path.join(this.root, 'operations.json'));
        this.busy = new Map();
    }
    read() {
        if (!fs.existsSync(this.file)) return { pending: {}, backups: {}, errors: [] };
        const state = JSON.parse(fs.readFileSync(this.file, 'utf8'));
        if (!state || ![state.pending, state.backups].every(o => o !== null && typeof o === 'object' && !Array.isArray(o)) || !Array.isArray(state.errors)) throw new Error('安装事务记录损坏，原文件已保留');
        const checked = (bucket, value, slug) => {
            if (typeof value !== 'string') throw new Error('安装事务路径缺失');
            const parts = safeRelative(value.replaceAll('\\', '/')).split('/');
            if (parts[0] !== bucket || !parts[1] || (bucket === 'backups' ? parts.length !== 2 || !parts[1].startsWith(slug + '-') : parts.length > 3)) throw new Error('安装事务路径与插件不匹配');
        };
        for (const [slug, backup] of Object.entries(state.backups)) checked('backups', backup, assertSlug(slug));
        for (const [slug, op] of Object.entries(state.pending)) {
            assertSlug(slug);
            if (op?.type === 'install') {
                checked('staging', op.stage, slug);
                if (op.dependencies !== undefined) {
                    if (!Array.isArray(op.dependencies)) throw new Error('安装事务依赖无效');
                    op.dependencies.forEach(assertSlug);
                }
            }
            else if (op?.type === 'rollback') checked('backups', op.backup, slug);
            else if (op?.type !== 'remove' || typeof op.plugin !== 'boolean' || typeof op.data !== 'boolean') throw new Error('无效的安装事务');
            if (op.phase !== undefined) {
                if (op.phase !== 'prepared' || typeof op.hadOriginal !== 'boolean' || safeRelative(op.destinationName) !== op.destinationName || op.destinationName.includes('/')) throw new Error('无效的事务恢复目标');
                checked('backups', op.recoveryBackup, slug);
            }
        }
        return state;
    }
    installedPaths(slugs) {
        const index = new Map();
        const { found } = scanPlugins(this.plugins, { slugs });
        for (const item of found) {
            const key = item.manifest.slug.toLowerCase();
            // A null value records an ambiguous owner, distinct from an unused slug.
            index.set(key, index.has(key) ? null : item.path);
        }
        return index;
    }
    current(slug, index) {
        const destination = path.join(this.plugins, assertSlug(slug));
        const key = slug.toLowerCase();
        index ??= this.installedPaths([slug]);
        const existing = index.get(key);
        if (existing && fs.lstatSync(existing, { throwIfNoEntry: false })?.isDirectory() &&
            readManifest(assertRealInside(this.plugins, existing)).slug === slug) return existing;
        if (index.has(key) || fs.lstatSync(destination, { throwIfNoEntry: false })) throw new Error('插件标识或目标目录冲突，请先核对目录');
        return destination;
    }
    async stage(file) {
        const key = path.resolve(file);
        if (this.busy.has(key)) return this.busy.get(key);
        const work = this.prepare([{ file: key }]);
        this.busy.set(key, work);
        try { return await work; } finally { this.busy.delete(key); }
    }
    async prepare(packages) {
        const stages = [], prepared = [];
        const budget = { entries: 0, bytes: 0 };
        try {
            for (const { file, entry } of packages) {
                const stage = path.join(this.root, 'staging', randomUUID());
                fs.mkdirSync(stage);
                stages.push(stage);
                const { payload, manifest } = await unpackPlugin(file, stage, budget);
                if (entry && (manifest.slug !== entry.slug || manifest.version !== entry.version ||
                    JSON.stringify(manifest.platform) !== JSON.stringify(entry.platform) ||
                    JSON.stringify(manifest.dependencies || []) !== JSON.stringify(entry.dependencies))) throw new Error('包内清单与上架版本不一致');
                const { legacySettingsEdits } = require('./legacy-settings.js');
                for (const { file, text } of legacySettingsEdits(payload, manifest)) fs.writeFileSync(file, text);
                prepared.push({ payload, slug: manifest.slug, version: manifest.version, dependencies: manifest.dependencies || [], entry });
            }
            // Read after asynchronous extraction. All selected packages enter the queue in one write.
            const state = this.read();
            const targets = prepared.flatMap(p => p.entry ? [p.slug, ...p.dependencies] : []);
            const index = targets.length ? this.installedPaths(targets) : undefined;
            const queued = new Set(Object.keys(state.pending).map(key => key.toLowerCase()));
            for (const { slug, version, payload, dependencies, entry } of prepared) {
                if (entry && fs.existsSync(this.current(slug, index))) throw new Error('本机已安装此插件');
                for (const dep of entry?.dependencies || []) {
                    const operation = state.pending[dep];
                    if (operation?.type !== 'install' && (operation?.plugin || !fs.existsSync(this.current(dep, index)))) throw new Error('安装期间依赖已变更：' + dep);
                }
                if (queued.has(slug.toLowerCase())) throw new Error('该插件已有待生效操作，请先完成或取消');
                queued.add(slug.toLowerCase());
                state.pending[slug] = { type: 'install', stage: path.relative(this.root, payload), version };
                if (entry) state.pending[slug].installOnly = true;
                if (dependencies.length) state.pending[slug].dependencies = dependencies;
                if (entry && slug !== prepared.at(-1).slug) state.pending[slug].autoDependency = true;
            }
            atomicWrite(this.file, state);
            const { slug, version } = prepared.at(-1);
            return { slug, version, restartRequired: true };
        } catch (error) {
            for (const stage of stages) fs.rmSync(assertRealInside(this.root, stage), { recursive: true, force: true });
            throw error;
        }
    }
    remove(slug, { plugin = true, data = false } = {}) {
        assertSlug(slug);
        const state = this.read();
        if (state.pending[slug]) throw new Error('该插件已有待生效操作');
        state.pending[slug] = { type: 'remove', plugin: !!plugin, data: !!data };
        atomicWrite(this.file, state);
        return true;
    }
    cancel(slug) {
        assertSlug(slug);
        const state = this.read(), toRemove = [slug], stages = [];
        const consumer = dep => Object.keys(state.pending).find(key => state.pending[key].dependencies?.includes(dep));
        const dependent = state.pending[slug]?.type === 'install' && consumer(slug);
        if (dependent) throw new Error('请先取消依赖此插件的安装：' + dependent);
        while (toRemove.length) {
            const key = toRemove.pop(), operation = state.pending[key];
            if (!operation) continue;
            if (operation.stage) stages.push(assertRealInside(path.join(this.root, 'staging'), path.join(this.root, operation.stage)));
            delete state.pending[key];
            for (const dep of operation.dependencies || []) {
                if (state.pending[dep]?.autoDependency && !consumer(dep)) toRemove.push(dep);
            }
        }
        atomicWrite(this.file, state);
        for (const stage of stages) fs.rmSync(stage, { recursive: true, force: true });
        return true;
    }
    rollback(slug) {
        const state = this.read(); assertSlug(slug);
        if (state.pending[slug]) throw new Error('请先完成或取消现有操作');
        const backup = state.backups[slug];
        if (!backup) throw new Error('没有可回退版本');
        assertRealInside(path.join(this.root, 'backups'), path.join(this.root, backup));
        state.pending[slug] = { type: 'rollback', backup }; atomicWrite(this.file, state); return true;
    }
    pendingSource(slug, operation) {
        if (operation.type === 'remove') return null;
        const bucket = operation.type === 'install' ? 'staging' : 'backups';
        const source = assertRealInside(path.join(this.root, bucket), path.join(this.root, operation.stage || operation.backup));
        const manifest = readManifest(source);
        if (manifest.slug !== slug) throw new Error('暂存插件标识不匹配');
        return { path: source, manifest };
    }
    applyPending() {
        const state = this.read();
        const targets = Object.keys(state.pending);
        let index;
        const recover = (slug, operation) => {
            if (operation.phase !== 'prepared') return;
            const destination = assertRealInside(this.plugins, path.join(this.plugins, operation.destinationName));
            const backup = assertRealInside(path.join(this.root, 'backups'), path.join(this.root, operation.recoveryBackup));
            for (const folder of [destination, backup]) if (fs.existsSync(folder) && readManifest(folder).slug !== slug) throw new Error('恢复目标与插件标识不匹配，已保留目录');
            if (operation.type !== 'remove' && fs.existsSync(destination)) {
                const bucket = operation.type === 'install' ? 'staging' : 'backups';
                const source = assertRealInside(path.join(this.root, bucket), path.join(this.root, operation.stage || operation.backup));
                if (!fs.existsSync(source) && (fs.existsSync(backup) || !operation.hadOriginal)) fs.renameSync(destination, source);
            }
            if (fs.existsSync(backup) && !fs.existsSync(destination)) fs.renameSync(backup, destination);
            delete operation.phase; delete operation.recoveryBackup; delete operation.destinationName; delete operation.hadOriginal;
        };
        for (const [slug, operation] of Object.entries(state.pending)) {
            let moved = false; let destination; let backup;
            try {
                assertSlug(slug);
                if (operation.phase === 'prepared') {
                    recover(slug, operation);
                    index = undefined;
                }
                index ??= this.installedPaths(targets);
                destination = assertRealInside(this.plugins, this.current(slug, index));
                if (operation.installOnly && fs.existsSync(destination)) throw new Error('本机已存在此插件，请取消市场安装');
                backup = path.join(this.root, 'backups', `${slug}-${randomUUID()}`);
                const source = this.pendingSource(slug, operation)?.path;
                Object.assign(operation, { phase: 'prepared', destinationName: path.basename(destination), recoveryBackup: path.relative(this.root, backup), hadOriginal: fs.existsSync(destination) });
                atomicWrite(this.file, state);
                if ((source || operation.plugin) && fs.existsSync(destination)) { fs.renameSync(destination, backup); moved = true; }
                if (source) fs.renameSync(source, destination);
                if (operation.type === 'remove' && operation.data) {
                    const data = assertRealInside(this.data, path.join(this.data, slug));
                    if (fs.existsSync(data)) fs.rmSync(data, { recursive: true });
                }
                if (moved) state.backups[slug] = path.relative(this.root, backup);
                delete state.pending[slug];
                state.errors = state.errors.filter(item => item.slug !== slug);
                atomicWrite(this.file, state);
                if (source) index.set(slug.toLowerCase(), destination);
                else if (operation.plugin) index.delete(slug.toLowerCase());
            } catch (error) {
                // Recovery may have moved a destination or restored a backup.
                index = undefined;
                try { recover(slug, operation); } catch (recoveryError) { error.message += `；恢复需要人工处理：${recoveryError.message}`; }
                if (moved && !fs.existsSync(destination) && fs.existsSync(backup)) fs.renameSync(backup, destination);
                state.errors = [...state.errors.filter(item => item.slug !== slug), { slug, message: error.message }].slice(-50);
                atomicWrite(this.file, state);
            }
        }
        return state;
    }

}
module.exports = { PluginInstaller };
