const fs = require('node:fs');
const path = require('node:path');
const { atomicWrite, atomicWriteAsync } = require('./atomic-json.js');
const { assertSlug, assertRealInside } = require('./paths.js');

const MAX_CONFIG_BYTES = 4 * 1024 * 1024;
const clone = value => JSON.parse(JSON.stringify(value));
function object(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('配置必须是 JSON 对象');
    const text = JSON.stringify(value);
    if (Buffer.byteLength(text) > MAX_CONFIG_BYTES) throw new Error('配置超过 4 MiB');
    return JSON.parse(text);
}
class ConfigStore {
    constructor(root) {
        this.root = path.resolve(root);
        fs.mkdirSync(this.root, { recursive: true });
        this.cache = new Map();
        this.queues = new Map();
    }
    file(slug) { return assertRealInside(this.root, path.join(this.root, assertSlug(slug), 'config.json')); }
    read(slug, defaults = {}) {
        const cleanDefaults = object(defaults);
        if (!this.cache.has(slug)) {
            const file = this.file(slug);
            let value;
            if (fs.existsSync(file)) {
                if (fs.statSync(file).size > MAX_CONFIG_BYTES) throw new Error('配置超过 4 MiB');
                try { value = object(JSON.parse(fs.readFileSync(file, 'utf8'))); }
                catch (error) { throw new Error(`配置损坏，原文件已保留：${slug}`, { cause: error }); }
            } else { value = cleanDefaults; atomicWrite(file, value); }
            this.cache.set(slug, value);
        }
        return { ...cleanDefaults, ...clone(this.cache.get(slug)) };
    }
    write(slug, value) {
        if (this.queues.has(slug)) throw new Error('该插件有异步写入尚未完成，请使用 setAsync');
        const clean = object(value);
        const file = this.file(slug);
        if (!this.cache.has(slug) && fs.existsSync(file)) this.read(slug);
        atomicWrite(file, clean);
        this.cache.set(slug, clean);
        return true;
    }
    writeAsync(slug, value) {
        const clean = object(value);
        const file = this.file(slug);
        const previous = this.queues.get(slug) || Promise.resolve();
        const work = previous.catch(() => {}).then(async () => {
            if (!this.cache.has(slug) && fs.existsSync(file)) this.read(slug);
            await atomicWriteAsync(file, clean);
            this.cache.set(slug, clean);
            return true;
        });
        this.queues.set(slug, work);
        work.finally(() => { if (this.queues.get(slug) === work) this.queues.delete(slug); }).catch(() => {});
        return work;
    }
}
module.exports = { ConfigStore };
