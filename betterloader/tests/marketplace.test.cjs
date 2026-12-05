const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { createHash } = require('node:crypto');
const { zipSync } = require('fflate');
const { execFileSync } = require('node:child_process');
const { buildMarket, previousListings } = require('../tools/marketplace.cjs');

const { createMarketplace } = require('../src/main/marketplace.js');
const { createProfileStore } = require('../src/main/store.js');
const { entryFromManifest, marketURL } = require('../src/core/marketplace.js');

const catalog = { categories: [{ id: 'productivity', label: '效率工具' }], plugins: [{ maintained: true, slug: 'builtin', platforms:['win32'] }] };

function pack(slug, version = '1.0', platform = ['win32'], dependencies = []) {
    const manifest = { manifest_version: 4, slug, name: '示例 ' + slug, version, description: '本地验收插件', platform, dependencies, authors: [{ name: '测试' }] };
    const bytes = Buffer.from(zipSync({ 'manifest.json': Buffer.from(JSON.stringify(manifest)) }));
    const entry = entryFromManifest(manifest, '效率工具', { bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
    return { bytes, entry };
}
async function fixture(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-market-test-'));
    const project = path.join(root, 'betterloader'), directory = path.join(root, 'bundled'), profile = path.join(root, 'profile');
    const output = path.join(root, 'pages'), listings = path.join(project, 'marketplace/plugins');
    for (const dir of [directory, output, listings]) fs.mkdirSync(dir, { recursive: true });
    const { createPreviewServer } = await import('../tools/preview.mjs');
    const server = createPreviewServer(output, '/project/');
    server.listen(0, '127.0.0.1'); await once(server, 'listening');
    t.after(async () => {
        await new Promise(done => server.close(done));
        fs.rmSync(root, { recursive: true, force: true });
    });
    const builtin = pack('builtin'), snapshot = path.join(directory, 'index.json');
    fs.writeFileSync(path.join(directory, builtin.entry.sha256 + '.zip'), builtin.bytes);
    fs.writeFileSync(snapshot, JSON.stringify({ schemaVersion: 1, plugins: [builtin.entry] }));
    const store = createProfileStore({ profile, data: path.join(profile, 'data'), plugins: path.join(profile, 'plugins') }, assert.fail);
    const endpoint = 'http://127.0.0.1:' + server.address().port + '/project/marketplace/';
    const client = (address = endpoint, request = fetch) => createMarketplace({ directory, endpoint: address, request, platform: 'win32',
        inventory: () => ({ plugins: store.plan('win32', false).plugins, pending: store.operations().pending }), stage: store.stageMarketPlugin });
    const git = (...args) => execFileSync('git', ['-c', 'user.name=Market test', '-c', 'user.email=test@example.invalid',
        '-c', 'commit.gpgSign=false', ...args], { cwd: project, stdio: ['ignore','pipe','pipe'] }).toString().trim();
    function submit(plugin, changes = {}) {
        const dir = path.join(listings, plugin.entry.slug);
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'listing.json'), JSON.stringify({ repository: 'developer/sample', revision: 'a'.repeat(40),
            version: plugin.entry.version, category: 'productivity', ...changes }));
        if (changes.withdrawn) fs.rmSync(path.join(dir, 'plugin.zip'), { force: true });
        else fs.writeFileSync(path.join(dir, 'plugin.zip'), plugin.bytes);
    }
    async function publish() {
        const files = await buildMarket(project, catalog);
        for (const [name, body] of files) {
            const file = path.join(output, name);
            fs.mkdirSync(path.dirname(file), {recursive:true}); fs.writeFileSync(file, body);
        }
    }
    return { root, project, listings, directory, snapshot, builtin, client, store, submit, publish, git, endpoint };
}

test('the QQ plugin market ranks Telegram chat and Anti Recall ahead of the bundled and community entries', async t => {
    const { directory, endpoint } = await fixture(t);
    const shipped = ['builtin','telegram_chat'].map(slug => pack(slug).entry);
    fs.writeFileSync(path.join(directory,'index.json'), JSON.stringify({schemaVersion:1,plugins:shipped}));
    const community = ['example','anti_recall'].map(slug => pack(slug).entry);
    const client = createMarketplace({directory,endpoint,request:async () => Response.json({schemaVersion:2,plugins:community})});
    const { plugins } = await client.list();
    assert.deepEqual(plugins.map(p => p.slug),['telegram_chat','anti_recall','builtin','example']);
    assert.deepEqual((await createMarketplace({directory}).list()).plugins.map(p => p.slug),['telegram_chat','builtin']);
});

test('PR validation is private to the build and merged ZIPs install from a Pages project path', async t => {
    const { project, git, client, store, endpoint, submit, publish } = await fixture(t);
    git('init','-b','main');
    git('commit','--allow-empty','-m','Initial market');
    const base = git('rev-parse','HEAD');
    await publish();
    git('switch','-c','submission');
    const p = pack('sample');
    submit(p); git('add','marketplace'); git('commit','-m','Submit sample');
    const checked = await buildMarket(project, catalog, previousListings(project, base));
    assert.deepEqual(checked.get('marketplace/v1/packages/' + p.entry.sha256 + '.zip'), p.bytes);
    assert.equal((await fetch(endpoint + 'v1/packages/' + p.entry.sha256 + '.zip')).status, 404);
    await assert.rejects(client().install('sample', p.entry.sha256), /下架/);
    git('switch','main'); git('merge','--ff-only','submission');
    await publish();
    assert.deepEqual((await client().list()).plugins.map(item => item.slug), ['builtin','sample']);
    const installs = await Promise.allSettled([client().install('sample', p.entry.sha256), client().install('sample', p.entry.sha256)]);
    assert.equal(installs.filter(r => r.status === 'fulfilled').length, 1);
    store.cancel('sample');
    await client().install('sample', p.entry.sha256);
    assert.deepEqual(store.applyPending().errors, []);
    assert.equal(store.plan('win32', false).plugins.sample.manifest.version, p.entry.version);
    await assert.rejects(client().install('sample', p.entry.sha256), /已安装/);

    const prior = previousListings(project, git('rev-parse','HEAD'));
    assert.ok(prior.has('sample'));
    submit(p, { repository: 'other/sample' });
    await assert.rejects(buildMarket(project, catalog, prior), /仓库不能被替换/);
    submit(pack('sample','1.0',['linux']));
    await assert.rejects(buildMarket(project, catalog, prior), /需要新版本/);
    submit(p, { withdrawn: true });
    await buildMarket(project, catalog, prior);
    await publish();
    await assert.rejects(client().install('sample', p.entry.sha256), /下架/);
});

test('a conflicting, corrupt or mismatched submission cannot enter the static catalog', async t => {
    const { project, listings, submit, builtin } = await fixture(t);
    submit(builtin);
    await assert.rejects(buildMarket(project,catalog), /重名/);
    fs.rmSync(path.join(listings, 'builtin'), {recursive:true});
    const sample = pack('sample'); submit(sample, {version:'2.0'});
    await assert.rejects(buildMarket(project,catalog), /版本不符/);
    submit(sample);
    fs.writeFileSync(path.join(listings,'sample/plugin.zip'), 'not a ZIP');
    await assert.rejects(buildMarket(project,catalog));
});
test('offline installs and market validation preserve the local profile', async t => {
    const { client, directory, snapshot, builtin, store, root, submit, publish } = await fixture(t);
    assert.throws(() => marketURL('http://example.org/'), /HTTPS/);
    const linux = pack('linux-only', '1.0', ['linux']);
    submit(linux); await publish();
    await assert.rejects(client().install('linux-only', linux.entry.sha256), /平台/);
    const offline = client('');
    assert.equal((await offline.list()).submissionURL, null);
    assert.deepEqual((await offline.list()).categories, ['效率工具']);
    const sorted = ['主题美化', '效率工具', '媒体工具'];
    fs.writeFileSync(snapshot, JSON.stringify({ schemaVersion: 1, categories: sorted, plugins: [builtin.entry] }));
    assert.deepEqual((await client('').list()).categories, sorted);
    const unavailable = await client('http://127.0.0.1:1/').list();
    assert.deepEqual(unavailable.plugins, [builtin.entry]);
    assert.match(unavailable.warning, /仍可安装/);
    await assert.rejects(offline.install('builtin', '0'.repeat(64)), /已变更/);
    fs.writeFileSync(snapshot, JSON.stringify({ schemaVersion: 1, plugins: [{ ...builtin.entry, slug: 'different' }] }));
    await assert.rejects(client('').install('different', builtin.entry.sha256), /包内清单/);
    await offline.install('builtin', builtin.entry.sha256);
    const other = path.join(root, 'profile/plugins/builtin');
    fs.mkdirSync(other);
    fs.writeFileSync(path.join(other, 'manifest.json'), JSON.stringify({ manifest_version: 4, slug: 'builtin', name: '自己的版本',
        version: 'local', description: '本地版本', platform: ['win32'], authors: [{ name: '测试' }] }));
    assert.match(store.applyPending().errors[0].message, /本机已存在/);
    assert.equal(store.plan('win32', false).plugins.builtin.manifest.version, 'local');
    store.cancel('builtin');
    fs.writeFileSync(path.join(directory, builtin.entry.sha256 + '.zip'), Buffer.from('changed'));
    await assert.rejects(offline.install('builtin', builtin.entry.sha256), /下载内容/);
    assert.deepEqual(store.operations().pending, {});
});

test('scoped market dependencies must resolve by their own identifiers on each supported platform', async t => {
    const { project, submit } = await fixture(t);
    const entries = { ...catalog, plugins:[...catalog.plugins,{slug:'original',repo:'developer/sample'}] };
    submit(pack('port','1',['win32'],['helper']), {variantOf:'original'});
    await assert.rejects(buildMarket(project,entries),/缺少依赖：helper/);
    submit(pack('helper','1',['linux']));
    await assert.rejects(buildMarket(project,entries),/依赖不可用：helper/);
    submit(pack('helper','1',['win32'],['port']));
    await assert.rejects(buildMarket(project,entries),/循环依赖/);
    submit(pack('helper'));
    const feed = JSON.parse((await buildMarket(project,entries)).get('marketplace/v2/index.json'));
    assert.equal(feed.plugins.find(p=>p.slug==='port').variantOf,'original');
    assert.ok(!feed.plugins.some(p=>p.slug==='original'));
    submit(pack('port'), {variantOf:'original',repository:'other/author'});
    await assert.rejects(buildMarket(project,entries),/关联原项目/);
    submit(pack('port'), {variantOf:'original'});
    submit(pack('original'), {repository:'third-party/replacement'});
    await assert.rejects(buildMarket(project,entries),/已归属其他上游仓库/);
});

test('ordinary plugin chains use the startup planner and reject substitute identifiers', async t => {
    const {project,submit} = await fixture(t);
    const records = { ...catalog, plugins:[...catalog.plugins,{slug:'provider',repo:'developer/sample'}] };
    submit(pack('provider-local'), {variantOf:'provider'});
    submit(pack('consumer','1',['win32'],['provider']));
    await assert.rejects(buildMarket(project,records),/consumer.*缺少依赖：provider/);
    submit(pack('provider','1',['linux']));
    await assert.rejects(buildMarket(project,records),/consumer.*依赖不可用：provider/);
    submit(pack('provider','1',['win32'],['consumer']));
    await assert.rejects(buildMarket(project,records),/循环依赖/);
    submit(pack('provider','1',['win32'],['builtin']));
    const feed = JSON.parse((await buildMarket(project,records)).get('marketplace/v2/index.json'));
    assert.deepEqual(feed.plugins.find(p=>p.slug==='consumer').dependencies,['provider']);
});

test('one click stages official archives and their dependencies together, preserving exact bytes and allowed origins', async t => {
    const { client, store, endpoint } = await fixture(t);
    const dep = pack('helper'), main = pack('selected', '2', ['win32'], ['helper']);
    const entries = [dep, main].map(p => ({ ...p.entry, upstream: { repository: 'author/demo',
        url: 'https://github.com/author/demo/releases/download/v2/' + p.entry.slug + '.zip' } }));
    let badRedirect = false, corrupt = true;
    const get = async (url, options) => {
        const where = new URL(url);
        if (where.href === endpoint + 'v2/index.json') return Response.json({schemaVersion:2, plugins:entries});
        if (where.href === entries[0].upstream.url) return new Response(dep.bytes);
        if (where.href === entries[1].upstream.url) {
            assert.equal(options.redirect, 'manual');
            return Response.redirect(badRedirect ? 'https://other.example/asset' : 'https://release-assets.githubusercontent.com/asset', 302);
        }
        assert.equal(where.href, 'https://release-assets.githubusercontent.com/asset');
        assert.equal(options.redirect,'error');
        return new Response(corrupt ? dep.bytes : main.bytes);
    };
    const market = client(endpoint, get);
    assert.equal((await market.list()).plugins.length,3);
    await assert.rejects(market.install('selected', main.entry.sha256));
    assert.deepEqual(store.operations().pending,{});
    badRedirect = true;
    await assert.rejects(market.install('selected', main.entry.sha256), /未知地址/);
    badRedirect = false; corrupt = false;
    await market.install('selected', main.entry.sha256);
    assert.deepEqual(Object.keys(store.operations().pending), ['helper','selected']);
    assert.throws(() => store.cancel('helper'), /请先取消/);
    store.cancel('selected');
    assert.deepEqual(store.operations().pending,{});
    await market.install('selected', main.entry.sha256);
    assert.deepEqual(store.applyPending().errors,[]);
    assert.equal(store.plan('win32',false).plugins.selected.status,'ready');
    const oldIndex = client(endpoint, async url => new URL(url).pathname.endsWith('/v2/index.json') ?
        new Response(null,{status:404}) : Response.json({ schemaVersion:1,plugins:[main.entry] }));
    assert.deepEqual((await oldIndex.list()).plugins.map(p=>p.slug),['builtin','selected']);
});

test('streamed ZIPs reject truncated, oversized, corrupt and interrupted responses before staging', async t => {
    const {directory, endpoint} = await fixture(t);
    const pkg = pack('streamed');
    let chunks, interrupt = false, staged = 0, tempFile;
    const get = async url => {
        if (String(url).endsWith('v2/index.json')) return Response.json({schemaVersion:2,plugins:[pkg.entry]});
        let index = 0;
        return new Response(new ReadableStream({ pull(controller) {
            if (index < chunks.length) controller.enqueue(chunks[index++]);
            else if (interrupt) controller.error(new Error('连接中断'));
            else controller.close();
        } }));
    };
    const market = createMarketplace({directory,endpoint,platform:'win32',request:get,
        inventory:() => ({plugins:{},pending:{}}),stage:async ([p]) => {
            staged++; tempFile=p.file; assert.deepEqual(fs.readFileSync(p.file),pkg.bytes); return true;
        }});
    const install = () => market.install(pkg.entry.slug,pkg.entry.sha256);
    for (const invalid of [[pkg.bytes.subarray(1)], [pkg.bytes,Buffer.from([0])], [Buffer.alloc(pkg.bytes.length)]]) {
        chunks = invalid;
        await assert.rejects(install(), /下载内容/);
    }
    interrupt=true; chunks=[pkg.bytes.subarray(0,8)];
    await assert.rejects(install(), /连接中断/);
    assert.equal(staged,0);
    interrupt=false; chunks=[pkg.bytes.subarray(0,8),pkg.bytes.subarray(8)];
    assert.equal(await install(),true);
    assert.equal(staged,1);
    assert.equal(fs.existsSync(path.dirname(tempFile)),false);
});
