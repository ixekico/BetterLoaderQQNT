// Exercise the release client against the built Pages site, without loading plugin entrypoints.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { createHash, randomUUID } = require('node:crypto');
const { createMarketplace } = require('../src/main/marketplace.js');
const { createProfileStore } = require('../src/main/store.js');
const { localMarketHost } = require('./marketplace.cjs');

async function verifyMarketInstalls() {
    const root = path.resolve(__dirname, '..');
    const site = process.env.BL_SITE_DIR ? path.resolve(process.env.BL_SITE_DIR) : path.join(root, 'dist/site');
    const directory = path.join(root, 'dist/marketplace');
    const reviewedIndex = fs.readFileSync(path.join(site, 'marketplace/v2/index.json'));
    const cache = process.argv.includes('--cache-for-preview') && path.join(root, 'dist/private-market-cache', createHash('sha256').update(reviewedIndex).digest('hex'));
    if (cache) fs.mkdirSync(path.join(cache, 'packages'), {recursive:true});
    const { createPreviewServer } = await import('./preview.mjs');
    const server = createPreviewServer(site, '/project/');
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-market-installs-'));
    const results = [];
    const catalog = JSON.parse(fs.readFileSync(path.join(root, 'catalog/index.json')));
    const recipes = JSON.parse(fs.readFileSync(path.join(root, 'catalog/pack-locks.json'))).packages;
    try {
        server.listen(0, '127.0.0.1');
        await once(server, 'listening');
        const endpoint = 'http://127.0.0.1:' + server.address().port + '/project/marketplace/';
        const { plugins, warning } = await createMarketplace({ directory, endpoint }).list();
        assert.equal(warning,'');
        let next = 0;
        async function worker() {
            while (next < plugins.length) {
                const entry = plugins[next++];
                const platform = entry.platform.includes(process.platform) ? process.platform : entry.platform[0];
                const profile = path.join(temp, entry.slug);
                const store = createProfileStore({ profile, plugins: path.join(profile,'plugins'), data: path.join(profile,'data') }, assert.fail);
                const client = createMarketplace({ directory, endpoint, platform, stage: async packages => {
                    const staged = await store.stageMarketPlugin(packages);
                    if (cache) for (const {file,entry} of packages) {
                        const dest = path.join(cache, 'packages', entry.sha256 + '.zip');
                        const draft = dest + '.' + randomUUID() + '.tmp';
                        fs.copyFileSync(file,draft);
                        fs.renameSync(draft,dest);
                    }
                    return staged;
                },
                    inventory: () => ({ plugins: store.plan(platform,false).plugins, pending: store.operations().pending }) });
                const result = { slug: entry.slug, version: entry.version, platform, dependencies: entry.dependencies };
                if (entry.variantOf) Object.assign(result,{ variantOf:entry.variantOf, name:entry.name });
                try {
                    const host = localMarketHost(entry, catalog);
                    if (host && !plugins.some(p => p.slug === host)) {
                        await assert.rejects(client.install(entry.slug,entry.sha256), e => e.message === '市场缺少依赖：' + host);
                        assert.deepEqual(store.operations().pending, {});
                        result.requiresInstalled = host;
                        const recipe = recipes.find(p => p.slug === host);
                        const file = process.env.BL_MARKET_HOSTS ? path.join(process.env.BL_MARKET_HOSTS, host + '.zip') :
                            path.join(root,'local-packages',recipe.localFile);
                        if (!fs.existsSync(file)) {
                            result.prerequisiteConfirmed = true;
                            results.push(result);
                            continue;
                        }
                        assert.equal(createHash('sha256').update(fs.readFileSync(file)).digest('hex'),recipe.packedSha256);
                        await store.stagePlugin(file);
                        assert.deepEqual(store.applyPending().errors,[]);
                        assert.equal(store.plan(platform,false).plugins[host].status,'ready');
                    }
                    await client.install(entry.slug,entry.sha256);
                    assert.deepEqual(store.applyPending().errors,[]);
                    const state = store.plan(platform,false).plugins[entry.slug];
                    assert.equal(state.manifest.version,entry.version);
                    assert.equal(state.status,'ready',state.reason);
                    result.ready = true;
                } catch (err) {
                    result.ready = false;
                    result.error = err.message.replaceAll(temp,'<profile>');
                    console.error(entry.slug + '：' + result.error);
                }
                results.push(result);
            }
        }
        await Promise.all([worker(),worker(),worker()]);
    } finally {
        await new Promise(done => server.close(done));
        fs.rmSync(temp,{recursive:true,force:true});
    }
    results.sort((a,b) => a.slug.localeCompare(b.slug,'en'));
    const passed = results.filter(r => r.ready).length;
    const checked = passed + results.filter(r => r.prerequisiteConfirmed).length;
    if (cache && passed === results.length) {
        assert.ok(reviewedIndex.equals(fs.readFileSync(path.join(site,'marketplace/v2/index.json'))));
        const plugins = JSON.parse(reviewedIndex).plugins.map(({upstream,...entry}) => entry);
        fs.writeFileSync(path.join(cache,'index.json.tmp'),JSON.stringify({schemaVersion:1,plugins}));
        fs.renameSync(path.join(cache,'index.json.tmp'),path.join(cache,'index.json'));
    }
    const report = { scope: 'market download, digest, dependency staging, apply and discovery', pluginCodeExecuted: false,
        total: results.length, passed, checked, results };
    const maintained = new Map(catalog.plugins.filter(p => p.maintained).map(p => [p.repo, p.slug]));
    const projects = catalog.plugins.filter(p => !p.maintained);
    const originals = new Map(results.filter(r => !r.variantOf).map(r => [r.slug,r]));
    const installed = projects.filter(p => originals.get(maintained.get(p.repo) || p.slug)?.ready).length;
    const scoped = results.filter(r => r.variantOf && r.ready);
    report.projects = { total:projects.length, installationVerified:installed, pending:projects.length-installed };
    report.scopedPackagesPassed = scoped.length;
    fs.writeFileSync(path.join(root,'verification/market-installs.json'),JSON.stringify(report,null,2)+'\n');
    const table = ['# QQ 插件市场安装覆盖', '',
        '按上游项目计数。维护版优先；每个可安装项目均使用独立临时配置目录验证下载、包校验、依赖暂存、应用安装及重新扫描。',
        '', `共 ${projects.length} 个项目。按原项目标识或已登记维护版统计，${installed} 个通过安装和扫描，${report.projects.pending} 个尚待适配。运行功能需单独验收。`,
        '', '| 项目 | 市场版本 | 安装结果 |', '| --- | --- | --- |'];
    for (const p of projects) {
        const r = originals.get(maintained.get(p.repo) || p.slug);
        table.push('| ' + p.name.replaceAll('|','\\|') + ' | ' + (r?.version || '—') + ' | ' +
            (r?.ready ? (r.requiresInstalled ? '已安装原版 ' + r.requiresInstalled + ' 时通过' : '安装与扫描通过') :
                r?.prerequisiteConfirmed ? '已验证缺少 ' + r.requiresInstalled + ' 时阻止安装' : r?.error || p.marketReason || '缺少安装结果').replaceAll('|','\\|') + ' |');
    }
    if (scoped.length) table.push('', '## 单独验收的分功能包', '',
        ...scoped.map(v => '- ' + v.name + ' ' + v.version + '（' + v.slug + '）'));
    fs.writeFileSync(path.join(root,'verification/market-coverage.md'),table.join('\n')+'\n');
    console.log(`安装与扫描 ${passed}/${results.length} 个包；按目录项目计 ${installed}/${projects.length}，待适配 ${report.projects.pending} 个。分功能包单列 ${scoped.length} 个。`);
    if (checked !== results.length) process.exitCode = 1;
}
verifyMarketInstalls().catch(error => { console.error(error.message); process.exitCode = 1; });
