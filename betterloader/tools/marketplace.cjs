const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { assertPluginSlug } = require('../src/core/paths.js');
const { unpackPlugin } = require('../src/core/plugin-package.js');
const { planPlugins } = require('../src/core/plugins.js');
const { entryFromManifest, marketIndex, maxPackageBytes, maxIndexBytes } = require('../src/core/marketplace.js');
const prerequisites = require('../src/core/legacy-prerequisites.json');
const { orderFeatured } = require('../src/core/featured-plugins.cjs');

// A reviewed original may depend on a host distributed outside the market.
// Keep the real dependency in the client index and validate every other edge.
function localMarketHost(entry, catalog) {
    const rule = prerequisites[entry.slug];
    if (!rule?.marketLocalHost || !entry.dependencies.includes(rule.requires)) return;
    const record = catalog.plugins.find(row => row.slug === entry.slug && row.marketArchive?.sha256 === entry.sha256);
    if (record && rule.manifests.includes(record.manifestSha256)) return rule.requires;
}

function regularFile(file, limit) {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.size > limit) throw new Error('需要大小限额以内的普通文件：' + path.basename(file));
    return fs.readFileSync(file);
}

async function buildMarket(root, catalog, previous = new Map()) {
    const market = path.join(root, 'marketplace');
    const reserved = new Set(catalog.plugins.filter(p => p.maintained).map(p => p.slug.toLowerCase()));
    const categories = new Map(catalog.categories.map(c => [c.id, c.label]));
    const official = new Map();
    const knownSources = new Map();
    for (const p of catalog.plugins.filter(p => p.slug && p.repo)) {
        const key = p.slug.toLowerCase();
        if (!knownSources.has(key)) knownSources.set(key,new Set());
        const sources = knownSources.get(key);
        sources.add(p.repo.toLowerCase());
        if (p.marketArchive?.repository) sources.add(p.marketArchive.repository.toLowerCase());
    }
    for (const p of catalog.plugins.filter(p => p.marketArchive)) {
        const key = assertPluginSlug(p.slug).toLowerCase();
        if (reserved.has(key) || official.has(key)) throw new Error('上游来源存在插件标识冲突：' + p.slug);
        official.set(key, p);
    }
    const files = new Map(), plugins = [], seen = new Map();
    const folder = path.join(market, 'plugins');
    if (fs.existsSync(market) && !fs.lstatSync(market).isDirectory()) throw new Error('市场目录不能是链接');
    const stat = fs.lstatSync(folder, { throwIfNoEntry: false });
    if (stat && !stat.isDirectory()) throw new Error('投稿目录不能是链接');
    for (const dir of (stat ? fs.readdirSync(folder, { withFileTypes: true }) : []).sort((a,b) => a.name < b.name ? -1 : 1)) {
        const slug = assertPluginSlug(dir.name), key = slug.toLowerCase();
        if (!dir.isDirectory() || reserved.has(key) || seen.has(key)) throw new Error('无效或重名的投稿目录：' + slug);
        seen.set(key, slug);
        const listingDir = path.join(folder, slug);
        const listing = JSON.parse(regularFile(path.join(listingDir, 'listing.json'), 8192));
        const { repository, revision, version, category, withdrawn = false } = listing;
        if (typeof repository !== 'string' || !/^[a-z\d-]+\/[a-z\d_.-]+$/i.test(repository) || /\/(?:\.|\.\.)$/.test(repository) ||
            typeof revision !== 'string' || !/^[0-9a-f]{40}$/.test(revision) || typeof version !== 'string' || !version.trim() ||
            version.length > 80 || !categories.has(category) || typeof withdrawn !== 'boolean') throw new Error('投稿资料无效：' + slug);
        const names = fs.readdirSync(listingDir).sort().join(',');
        if (listing.variantOf !== undefined) {
            assertPluginSlug(listing.variantOf);
            const original = catalog.plugins.find(p => !p.maintained && p.slug === listing.variantOf &&
                p.repo.toLowerCase() === repository.toLowerCase());
            if (!original || original.slug.toLowerCase() === key) throw new Error('分功能版需使用独立标识并关联原项目：' + slug);
        }
        if (names !== (withdrawn ? 'listing.json' : 'listing.json,plugin.zip')) throw new Error('投稿文件与上架状态不符：' + slug);
        const prior = previous.get(slug);
        if (prior && prior.listing.variantOf !== listing.variantOf) throw new Error('已登记的分功能版归属不能替换：' + slug);
        if (knownSources.has(key) && !knownSources.get(key).has(repository.toLowerCase())) throw new Error('插件标识已归属其他上游仓库：' + slug);
        if (prior && prior.listing.repository.toLowerCase() !== repository.toLowerCase()) throw new Error('已登记的插件仓库不能被替换：' + slug);
        if (withdrawn) {
            if (prior && version !== prior.listing.version) throw new Error('下架应保留原版本：' + slug);
            continue;
        }
        const bytes = regularFile(path.join(listingDir, 'plugin.zip'), maxPackageBytes);
        const sha256 = createHash('sha256').update(bytes).digest('hex');
        if (prior && prior.listing.version === version && (prior.listing.withdrawn || prior.digest() !== sha256)) throw new Error('重新上架或更换 ZIP 需要新版本：' + slug);
        const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'betterloader-pr-'));
        try {
            const archive = path.join(temp, 'plugin.zip'), target = path.join(temp, 'contents');
            fs.writeFileSync(archive, bytes); fs.mkdirSync(target);
            const { manifest } = await unpackPlugin(archive, target);
            if (manifest.slug !== slug || manifest.version !== version) throw new Error('ZIP 清单与投稿的标识或版本不符：' + slug);
            const entry = entryFromManifest(manifest, categories.get(category), { bytes: bytes.length, sha256 });
            if (listing.variantOf) entry.variantOf = listing.variantOf;
            plugins.push(entry);
        } finally { fs.rmSync(temp, { recursive: true, force: true }); }
        files.set('marketplace/v1/packages/' + sha256 + '.zip', bytes);
    }
    for (const slug of previous.keys()) {
        if (seen.get(slug.toLowerCase()) !== slug) throw new Error('下架请保留标识和 listing.json：' + slug);
    }
    const index = { schemaVersion: 1, plugins };
    marketIndex(index);
    const json = Buffer.from(JSON.stringify(index));
    if (json.length > maxIndexBytes) throw new Error('市场索引超过客户端容量');
    files.set('marketplace/v1/index.json', json);
    const upstream = [...official].filter(([key]) => !seen.has(key)).map(([, p]) => ({
        slug: p.slug, name: p.name, version: p.version, description: p.summary, platform: p.platforms, dependencies: p.dependencies,
        authors: p.authors.map(a => a.name), category: p.category, bytes: p.marketArchive.bytes, sha256: p.marketArchive.sha256,
        upstream: { repository: p.marketArchive.repository, url: p.marketArchive.url }
    }));
    const all = { schemaVersion: 2, plugins: orderFeatured([...plugins, ...upstream]) };
    all.plugins = marketIndex(all, 2);
    // Simulate a fresh profile with the same planner used at startup. Only an
    // exact plugin identifier can satisfy a dependency, including for originals.
    const bundled = catalog.plugins.filter(p => p.maintained).map(p => ({
        slug: p.slug, platform: p.platforms, dependencies: p.dependencies
    }));
    const inventory = [...bundled, ...all.plugins].map(manifest => ({ manifest, path: manifest.slug }));
    for (const platform of new Set(inventory.flatMap(({manifest}) => manifest.platform))) {
        const { plugins: planned } = planPlugins(inventory, { platform, dataRoot: '' });
        const blocked = Object.values(planned).filter(p => {
            if (p.incompatible || p.status === 'ready') return false;
            const local = localMarketHost(p.manifest, catalog);
            return !local || p.reason !== '缺少依赖：' + local ||
                p.manifest.dependencies.some(dep => dep !== local && planned[dep]?.status !== 'ready');
        });
        if (blocked.length) throw new Error(platform + ' 市场依赖校验失败：' +
            blocked.map(p => p.manifest.slug + '（' + p.reason + '）').join('、'));
    }
    const publicIndex = Buffer.from(JSON.stringify(all));
    if (publicIndex.length > maxIndexBytes) throw new Error('市场索引超过客户端容量');
    files.set('marketplace/v2/index.json', publicIndex);
    return files;
}

// Read identities and original ZIPs from the target branch, never from PR-supplied history files.
function previousListings(root, base) {
    if (!/^[0-9a-f]{40}$/.test(base)) throw new Error('需要完整的基线提交号');
    const git = (...args) => execFileSync('git', args, { cwd: root, maxBuffer: maxPackageBytes + 65536 });
    const prefix = git('rev-parse', '--show-prefix').toString().trim() + 'marketplace/plugins/';
    const tree = git('ls-tree', '-rz', '--full-tree', base, '--', prefix).toString().split('\0');
    const previous = new Map();
    for (const entry of tree) {
        const [info, name] = entry.split('\t');
        if (!name?.endsWith('/listing.json')) continue;
        const slug = name.slice(prefix.length, -'/listing.json'.length);
        const listing = JSON.parse(git('cat-file', 'blob', info.split(' ')[2]));
        previous.set(slug, { listing, digest: () => createHash('sha256').update(git('show', base + ':' + prefix + slug + '/plugin.zip')).digest('hex') });
    }
    return previous;
}

if (require.main === module) {
    const root = path.resolve(__dirname, '..');
    const catalog = JSON.parse(fs.readFileSync(path.join(root, 'catalog/index.json')));
    const base = process.argv[2];
    buildMarket(root, catalog, base ? previousListings(root, base) : new Map()).then(files => {
        console.log('通过索引校验的社区插件：' + JSON.parse(files.get('marketplace/v2/index.json')).plugins.length);
    }).catch(error => { console.error(error.message); process.exitCode = 1; });
}
module.exports = { buildMarket, previousListings, localMarketHost };
