import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildWebsite } from '../website/build.mjs';
import { renderDocument } from '../website/markdown.mjs';

function fixture(t) {
    const root = mkdtempSync(path.join(tmpdir(), 'betterloader-site-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    for (const dir of ['catalog','docs','dist/downloads']) mkdirSync(path.join(root, dir), { recursive: true });
    for (const id of ['install','user','developer','deployment']) writeFileSync(path.join(root, 'docs', id + '.md'), '# ' + id + '\n\n[开发文档](developer.md#开发)\n## 开发');
    writeFileSync(path.join(root, 'docs/user.md'), '# 使用指南\n\n[开发文档](developer.md#开发)\n## 从插件市场安装');
    const hashes = Object.create(null);
    for (const id of ['core','compact']) {
        const data = Buffer.from(id);
        writeFileSync(path.join(root, 'dist/downloads', id + '.zip'), data);
        hashes[id] = { filename: id + '.zip', bytes: data.length, version: '1.0.0', sha256: createHash('sha256').update(data).digest('hex') };
    }
    const releases = { core: hashes.core, plugins: [{ ...hashes.compact, slug: 'compact' }] };
    writeFileSync(path.join(root,'dist/downloads/index.json'), JSON.stringify(releases));
    const items = [
        {
            id: 'local-compact', slug: 'compact', name: '紧凑模式', version: '1.0.0',
            categoryId: 'interface', category: '界面优化', summary: '收起聊天窗口两侧的栏位。',
            repo: 'sample/compact', source: 'https://github.com/sample/compact', maintained: true, platforms: ['linux','win32']
        },
        {
            id: 'legacy-ui', name: '<img src=x>', slug: 'legacy-ui',
            categoryId: 'theme', category: '主题美化', summary: '自定义 <聊天背景> 与主题色。',
            repo: '不可信标题', source: 'javascript:alert(1)', status: 'incompatible', note: '"<&>', platforms: ['darwin']
        }
    ];
    const catalog = path.join(root,'catalog/index.json');
    const categories = [{ id: 'theme', label: '主题美化' }, { id: 'interface', label: '界面优化' }];
    const writeCatalog = plugins => writeFileSync(catalog, JSON.stringify({ categories, plugins }));
    writeCatalog(items);
    return { root, writeCatalog, items, releases, out: name => path.join(root,'dist/site',name) };
}

test('静态输出使用相对链接、转义社区文本、只提供经过散列校验的包', async t => {
    const f = fixture(t), result = await buildWebsite(f.root);
    assert.equal(result.plugins, 2);
    assert.equal(result.documents, 4);
    const html = readFileSync(f.out('plugins/legacy-ui.html'), 'utf8');
    assert.match(html, /&lt;img src=x&gt;/);
    assert.doesNotMatch(html, /href="javascript:|<img src=x>|href="\/|src="https?:/i);
    assert.match(html,/清单不兼容/);
    assert.doesNotMatch(html.split('<details')[0], /清单不兼容|待适配|可直接安装|在 QQ 设置的插件市场搜索/);
    const local = readFileSync(f.out('plugins/local-compact.html'), 'utf8');
    assert.match(local, /href="\.\.\/docs\/user\.html#[^"]+">安装指南/);
    assert.match(local, /在 QQ 设置的插件市场搜索/);
    const catalogBody = readFileSync(f.out('plugins/index.html'), 'utf8').split('<script type="application/json"')[0];
    assert.match(catalogBody, /<ul[^>]*aria-label="插件列表"/);
    assert.doesNotMatch(catalogBody, /可直接安装|待适配|查看上游|清单不兼容|缺少清单|分功能版可安装|需自行打包/);
    assert.ok(catalogBody.includes('收起聊天窗口两侧的栏位。'));
    assert.ok(catalogBody.includes('自定义 &lt;聊天背景&gt; 与主题色。'));
    assert.ok(catalogBody.includes('界面优化') && catalogBody.includes('主题美化'));
    assert.doesNotMatch(catalogBody, /<img src=x>|<聊天背景>|href="javascript:/);
    assert.match(readFileSync(f.out('index.html'), 'utf8'), /href="docs\/install\.html"/);
    assert.match(local, /href="\.\.\/downloads\/compact.zip" download/);
    assert.ok(!local.includes(f.releases.plugins[0].sha256));
    assert.deepEqual(readFileSync(f.out('downloads/compact.zip')), Buffer.from('compact'));
    const guide = readFileSync(f.out('docs/user.html'), 'utf8');
    assert.ok(guide.includes('href="developer.html#开发"'));
    const first = readFileSync(f.out('.betterloader-build.json'));
    await buildWebsite(f.root);
    assert.deepEqual(readFileSync(f.out('.betterloader-build.json')), first);
});

test('各入口在首个外部资源前声明由站点管理配色', async t => {
    const f = fixture(t);
    await buildWebsite(f.root);
    for (const file of ['index.html', 'compare.html', 'plugins/index.html', 'plugins/legacy-ui.html', 'docs/user.html']) {
        const [head] = readFileSync(f.out(file), 'utf8').split(/<(?:link|script|style)\b/i, 1);
        assert.match(head, /<meta name="darkreader-lock"/, file);
        assert.match(head, /<meta name="color-scheme" content="light dark only">/, file);
    }
});

test('提供插件列表的页面加载目录脚本，手册和详情使用轻量脚本', async t => {
    const f = fixture(t);
    await buildWebsite(f.root);
    for (const page of ['index.html', 'compare.html', 'docs/install.html', 'plugins/legacy-ui.html', 'plugins/index.html']) {
        const html = readFileSync(f.out(page), 'utf8');
        const scripts = Array.from(html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g), match => path.posix.basename(match[1]));
        const directoryPage = ['index.html', 'compare.html', 'plugins/index.html'].includes(page);
        assert.deepEqual(scripts, ['appearance.js', directoryPage ? 'catalog.js' : 'site.js'], page);
        for (const script of scripts) assert.ok(existsSync(f.out('assets/' + script)), script);
    }
});

test('首页、维护包和打包配方都省略摘要，下载与配方入口仍可用', async t => {
    const f = fixture(t);
    const recipe = { ...f.items[1], manifestSha256: 'b'.repeat(64), pack: {
        sourceUrl: 'https://example.org/plugin.zip', inputBytes: 1234,
        inputSha256: 'c'.repeat(64), packedSha256: 'd'.repeat(64)
    }, delivery: { kind: 'release', url: 'https://example.org/releases' } };
    f.writeCatalog([f.items[0], recipe]);
    await buildWebsite(f.root);
    const stamp = JSON.parse(readFileSync(f.out('.betterloader-build.json'), 'utf8'));
    for (const file of Object.keys(stamp).filter(name => name.endsWith('.html'))) {
        assert.doesNotMatch(readFileSync(f.out(file), 'utf8'), /sha[- ]?256|校验清单|[a-f0-9]{64}/i, file);
    }
    const html = readFileSync(f.out('plugins/legacy-ui.html'), 'utf8');
    assert.match(html, /href="https:\/\/example\.org\/plugin\.zip"/);
    assert.match(html, /本地打包指南/);
    assert.match(html, /href="https:\/\/example\.org\/releases"[^>]*>上游发布页</);
    assert.ok(!existsSync(f.out('downloads/SHA256SUMS.txt')));
    assert.equal(JSON.parse(readFileSync(f.out('downloads/index.json'), 'utf8')).core.sha256, f.releases.core.sha256);
});

test('安装的 Layro 组件匹配注册表安装记录，序列化后的目录文字保持原样', async t => {
    const website = new URL('../website/', import.meta.url);
    const records = JSON.parse(readFileSync(new URL('layro-sources.json', website), 'utf8'));
    for (const record of records) {
        for (const file of record.files) {
            const source = readFileSync(new URL(file.path, website), 'utf8').replaceAll('\r\n', '\n');
            assert.equal(createHash('sha256').update(source).digest('hex'), file.sha256, record.id + ' / ' + file.path);
        }
    }
    const f = fixture(t);
    const description = '文本中的 </script> 和 & 符号';
    f.writeCatalog([f.items[0], { ...f.items[1], description }]);
    await buildWebsite(f.root);
    const html = readFileSync(f.out('plugins/legacy-ui.html'), 'utf8');
    const data = JSON.parse(html.match(/<script type="application\/json" id="page-data">(.*?)<\/script>/s)[1]);
    assert.equal(data.content.item.description, description);
    assert.equal(data.content.item.source, undefined);
    assert.ok(!html.includes(description));
});

test('首页与独立目录预渲染同一份插件数据，首页详情链接使用正确的相对路径', async t => {
    const f = fixture(t);
    await buildWebsite(f.root);
    const home = readFileSync(f.out('index.html'), 'utf8');
    assert.equal(readFileSync(f.out('compare.html'), 'utf8'), home);
    const homeMain = home.match(/<main\b[^>]*>(.*?)<\/main>/s)[1];
    assert.match(homeMain, /下载 BetterLoader/);
    assert.match(homeMain, /href="downloads\/core\.zip"[^>]*download/);
    assert.match(homeMain, /href="docs\/install\.html"/);
    assert.match(homeMain, /href="#plugins"[^>]*>.*?浏览插件/s);
    assert.doesNotMatch(homeMain, /含 Windows 安装脚本|下载记录|(?:KiB|MiB)|安装步骤操作|打开 ZIP/);
    assert.match(homeMain, /<h2 id="catalog-title">插件目录<\/h2>/);
    assert.match(homeMain, /href="plugins\/local-compact\.html#from-home-local-compact"/);
    assert.match(homeMain, /href="plugins\/legacy-ui\.html#from-home-legacy-ui"/);
    assert.ok(homeMain.includes('紧凑模式'));
    const data = html => JSON.parse(html.match(/<script type="application\/json" id="page-data">(.*?)<\/script>/s)[1]).content;
    const standalone = data(readFileSync(f.out('plugins/index.html'), 'utf8'));
    assert.deepEqual(data(home).rows, standalone.rows);
    assert.deepEqual(data(home).categories, standalone.categories);
    f.writeCatalog([{ ...f.items[0], name: '另一个显示名' }]);
    await buildWebsite(f.root);
    const updated = readFileSync(f.out('index.html'), 'utf8');
    assert.ok(updated.includes('另一个显示名'));
    assert.ok(!updated.includes('plugins/legacy-ui.html'));
});

test('目录标识不分大小写冲突、目录逃逸、包摘要不符时停止构建', async t => {
    const f = fixture(t);
    for (const id of ['../escape', 'LOCAL-COMPACT','index']) {
        f.writeCatalog([...f.items, { id, name: 'no' }]);
        await assert.rejects(buildWebsite(f.root), /目录标识/);
    }
    f.writeCatalog(f.items);
    writeFileSync(path.join(f.root,'dist/downloads/core.zip'), 'changed');
    await assert.rejects(buildWebsite(f.root), /发布包校验失败/);
    assert.equal(existsSync(f.out('index.html')), false);
});

test('增量构建移除旧目录中已下架的页面，保留非构建文件', async t => {
    const f = fixture(t);
    await buildWebsite(f.root);
    writeFileSync(f.out('note.txt'), 'user');
    f.writeCatalog([f.items[0]]);
    await buildWebsite(f.root);
    assert.equal(existsSync(f.out('plugins/legacy-ui.html')), false);
    assert.equal(readFileSync(f.out('note.txt'), 'utf8'), 'user');
});

test('Pages publishes the reviewed ZIP unchanged and removes it from an incremental build on withdrawal', async t => {
    const f = fixture(t);
    const dir = path.join(f.root,'marketplace/plugins/sample');
    mkdirSync(dir,{recursive:true});
    const listing = { repository:'author/sample', revision:'a'.repeat(40), version:'1.0', category:'theme' };
    writeFileSync(path.join(dir,'listing.json'), JSON.stringify(listing));
    const { zipSync } = await import('fflate');
    const manifest = {manifest_version:4,slug:'sample',name:'示例',version:'1.0',description:'示例主题',platform:['win32'],authors:[{name:'作者'}]};
    const bytes = Buffer.from(zipSync({'manifest.json':Buffer.from(JSON.stringify(manifest))}));
    writeFileSync(path.join(dir,'plugin.zip'),bytes);
    await buildWebsite(f.root);
    const index = () => JSON.parse(readFileSync(f.out('marketplace/v1/index.json'))).plugins;
    assert.equal(index()[0].slug,'sample');
    const zip = f.out('marketplace/v1/packages/' + index()[0].sha256 + '.zip');
    assert.deepEqual(readFileSync(zip),bytes);
    rmSync(path.join(dir,'plugin.zip'));
    writeFileSync(path.join(dir,'listing.json'), JSON.stringify({...listing,withdrawn:true}));
    await buildWebsite(f.root);
    assert.deepEqual(index(),[]);
    assert.equal(existsSync(zip),false);
});

test('文档渲染保留代码、表格、标题锚点，HTML 与危险链接不执行', () => {
    const raw = '# 入门\n\n## 日志\n\n## 日志\n\n```js\nconsole.log("<script>")\n```\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n**重点** [文档](developer.md) [危险](javascript:evil) <script>x()</script>\n3. 三';
    const html = renderDocument(raw,'user.md',new Map([['developer.md',{page:'developer.html'}]]));
    assert.match(html, /id="日志-1"/);
    assert.ok(html.includes('console.log(&quot;&lt;script&gt;&quot;)'));
    assert.match(html, /<thead>.+<\/thead><tbody>.+<\/tbody>/);
    assert.match(html, /<strong>重点<\/strong>/);
    assert.match(html, /<ol start="3">/);
    assert.doesNotMatch(html, /<script>|href="javascript:/);
});
