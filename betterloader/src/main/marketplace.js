const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { assertPluginSlug } = require('../core/paths.js');
const { LIMITS } = require('../core/plugin-package.js');
const { orderFeatured } = require('../core/featured-plugins.cjs');
const { marketURL, marketIndex, maxIndexBytes, readLimited, digestPattern } = require('../core/marketplace.js');

async function writeVerifiedArchive(source, file, entry) {
    let size = 0;
    const hash = createHash('sha256');
    const verify = new Transform({
        transform(chunk, encoding, done) {
            size += chunk.byteLength;
            if (size > entry.bytes) return done(new Error('下载内容超过上架版本的大小'));
            hash.update(chunk);
            done(null, chunk);
        },
        flush(done) {
            if (size !== entry.bytes || hash.digest('hex') !== entry.sha256) return done(new Error('下载内容与上架版本不一致，请刷新后重试'));
            done();
        }
    });
    await pipeline(source, verify, fs.createWriteStream(file, { flags: 'wx', mode: 0o600 }));
}

function createMarketplace({ directory, endpoint, platform, stage, inventory, request = fetch }) {
    const snapshot = JSON.parse(fs.readFileSync(path.join(directory, 'index.json'), 'utf8'));
    const bundled = marketIndex(snapshot);
    const reserved = new Set(bundled.map(plugin => plugin.slug.toLowerCase()));
    const address = endpoint || snapshot.endpoint;
    const base = address ? marketURL(address) : null;
    async function marketBody(relative, timeout, optional = false) {
        const response = await request(new URL(relative, base), {
            redirect: 'error', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(timeout)
        });
        if (!response.ok || !response.body) {
            await response.body?.cancel();
            if (optional && response.status === 404) return null;
            throw new Error('市场暂时无法提供此内容，请刷新后重试');
        }
        return response.body;
    }
    async function community() {
        if (!base) return [];
        const current = await marketBody('v2/index.json', 5000, true);
        const body = current ?? await marketBody('v1/index.json', 5000);
        const entries = marketIndex(JSON.parse(await readLimited(body, maxIndexBytes)), current ? 2 : 1);
        return entries.filter(p => !reserved.has(p.slug.toLowerCase()));
    }
    async function upstreamBody(item) {
        const options = { redirect: 'manual', credentials: 'omit', signal: AbortSignal.timeout(60000) };
        let response = await request(item.upstream.url, options);
        if ([301,302,303,307,308].includes(response.status)) {
            const location = response.headers.get('location');
            await response.body?.cancel();
            const target = new URL(location, item.upstream.url);
            if (!location || target.origin !== 'https://release-assets.githubusercontent.com' || target.username || target.password) throw new Error('作者发行包重定向到了未知地址');
            response = await request(target, { ...options, redirect: 'error' });
        }
        if (!response.ok || !response.body) {
            await response.body?.cancel();
            throw new Error('作者的发行包暂时无法下载：' + item.name);
        }
        return response.body;
    }
    return {
        async list() {
            let additional = [], warning = '';
            try { additional = await community(); }
            catch { warning = '社区市场暂时无法连接，仍可安装随框架提供的插件。'; }
            const plugins = orderFeatured([...bundled, ...additional]);
            const categories = [...new Set([...(snapshot.categories || []), ...plugins.map(p => p.category)])];
            return { plugins, categories, submissionURL: base, warning };
        },
        async install(slug, digest) {
            assertPluginSlug(slug);
            if (typeof digest !== 'string' || !digestPattern.test(digest)) throw new Error('请选择市场中已上架的版本');
            const available = new Map(bundled.map(p => [p.slug, p]));
            let loaded = false;
            async function lookup(id) {
                if (!available.has(id) && !loaded) {
                    for (const p of await community()) available.set(p.slug, p);
                    loaded = true;
                }
                return available.get(id);
            }
            const item = await lookup(slug);
            if (!item || item.sha256 !== digest) throw new Error('此版本已变更或下架，请刷新市场');
            const { plugins, pending } = inventory();
            if (Object.hasOwn(pending, slug)) throw new Error('该插件已有待生效操作');
            const ordered = new Set(), visiting = new Set();
            let downloadBytes = 0;
            async function visit(entry) {
                if (ordered.has(entry)) return;
                if (visiting.has(entry.slug)) throw new Error('插件依赖存在循环：' + entry.name);
                if (!entry.platform.includes(platform)) throw new Error('此插件不支持当前平台：' + entry.name);
                visiting.add(entry.slug);
                for (const dep of entry.dependencies) {
                    if (pending[dep]?.plugin) throw new Error('依赖正在等待卸载：' + dep);
                    if (plugins[dep] || pending[dep]?.type === 'install') continue;
                    const dependency = await lookup(dep);
                    if (!dependency) throw new Error('市场缺少依赖：' + dep);
                    await visit(dependency);
                }
                visiting.delete(entry.slug);
                ordered.add(entry);
                downloadBytes += entry.bytes;
                if (downloadBytes > LIMITS.archive) throw new Error('所选插件和依赖的下载总量超过 64 MiB');
            }
            await visit(item);
            const temp = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'betterloader-market-'));
            try {
                const packages = [];
                for (const entry of ordered) {
                    let source;
                    if (reserved.has(entry.slug.toLowerCase())) source = fs.createReadStream(path.join(directory, entry.sha256 + '.zip'));
                    else if (entry.upstream) source = await upstreamBody(entry);
                    else source = await marketBody('v1/packages/' + entry.sha256 + '.zip', 30000);
                    const file = path.join(temp, entry.sha256 + '.zip');
                    await writeVerifiedArchive(source, file, entry);
                    packages.push({ file, entry });
                }
                return await stage(packages);
            } finally { await fs.promises.rm(temp, { recursive: true, force: true }); }
        }
    };
}
module.exports = { createMarketplace };
