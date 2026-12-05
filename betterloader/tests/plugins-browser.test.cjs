// Browser-only host fixture: no QQ installation, account or external requests.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const path = require('node:path');
const fs = require('node:fs');
const { chromium, expect } = require('@playwright/test');

const root = path.resolve(__dirname, '..');
const origin = 'https://plugins.test.invalid';
const names = ['brevity-btn', 'custom_css', 'LiteLoaderQQNT-Esc-Shortcut-Key', 'mspring-theme', 'qr_code', 'window_on_top'];
const resources = new Map(names.map(name => ['/plugins/' + name + '/renderer.js', ['application/javascript', 'plugins/' + name + '/renderer.js']]));
resources.set('/framework/settings/renderer.js', ['application/javascript', 'src/renderer/settings/renderer.js']);
resources.set('/framework/settings/view.js', ['application/javascript', 'src/renderer/settings/view.js']);
resources.set('/framework/settings/style.css', ['text/css', 'src/renderer/settings/style.css']);
resources.set('/framework/components/element.js', ['application/javascript', 'src/renderer/components/element.js']);
resources.set('/framework/components/elements/switch.js', ['application/javascript', 'src/renderer/components/elements/switch.js']);
for (const name of ['list', 'item', 'divider']) {
    resources.set('/framework/components/elements/' + name + '.js', ['application/javascript', 'src/renderer/components/elements/' + name + '.js']);
}
resources.set('/framework/plugin-ui.js', ['application/javascript', 'src/renderer/plugin-ui.js']);
for (const file of ['renderer/triggers/renderer.js', 'renderer/triggers/selector/setting.js', 'renderer/runtime.js', 'common/runtime.js', 'renderer/plugin-ui.js']) {
    resources.set('/src/' + file, ['application/javascript', 'src/' + file]);
}
resources.set('/sdk.js', ['application/javascript', 'src/renderer/plugin-ui.js']);
resources.set('/plugins/mspring-theme/theme.css', ['text/css', 'plugins/mspring-theme/theme.css']);
resources.set('/plugins/qr_code/vendor/jsQR.mjs', ['application/javascript', 'plugins/qr_code/vendor/jsQR.mjs']);
const html = '<!doctype html><html lang="zh-CN"><meta charset=utf-8><script type=importmap>{"imports":{"local://root/src/renderer/plugin-ui.js":"/sdk.js"}}</script><title>Plugin fixture</title><body><div class="window-control-area"></div><div class="container"><aside class="sidebar"><nav class="sidebar-nav"><a href="#/main/message">聊天</a><span class="vip-entry">会员</span></nav></aside></div><div id="sample">示例</div><main id="settings"></main></body></html>';

test('six plugin renderer entry points / Chromium host fixture', async t => {
    const channel = process.env.BROWSER_CHANNEL || (process.platform === 'win32' ? 'msedge' : 'chromium');
    const browser = await chromium.launch({ channel, headless: true });
    t.after(() => browser.close());
    const content = 'BetterLoader · 离线二维码';
    const png = await require('qrcode').toBuffer(content, { width: 220, margin: 4 });
    async function fixture(t, config = {}) {
        const page = await browser.newPage({ viewport: { width: 860, height: 640 } });
        const errors = [], unexpected = [], requests = [];
        page.on('pageerror', error => errors.push(error.message));
        t.after(async () => { await page.close(); assert.deepEqual(errors, []); assert.deepEqual(unexpected, []); });
        await page.route('**/*', async route => {
            const url = new URL(route.request().url());
            if (url.origin === origin) {
                requests.push(url.pathname);
                if (url.pathname === '/') return route.fulfill({ contentType: 'text/html;charset=utf-8', body: html });
                if (url.pathname === '/code.png') return route.fulfill({ contentType: 'image/png', body: png });
                if (resources.has(url.pathname)) {
                    const [contentType, file] = resources.get(url.pathname);
                    return route.fulfill({ contentType, body: fs.readFileSync(path.join(root, file)) });
                }
            }
            unexpected.push(url.href);
            await route.abort();
        });
        await page.addInitScript(initial => {
            const state = window.fixture = { config: initial, pinned: true, hides: 0, writes: 0, toggles: 0, canWrite: true };
            window.LiteLoader = { os: { platform: 'win32' }, api: { config: {
                async get(id, defaults) { return { ...defaults, ...state.config[id] }; },
                async set(id, value) { if (!state.canWrite) return false; state.config[id] = value; state.writes++; return true; }
            } } };
            window.betterEscape = { async hide() { state.hides++; return true; } };
            window.betterPin = {
                async get() { return state.pinned; },
                async toggle() { state.toggles++; if (state.holdToggle) await new Promise(done => state.release = done); return state.pinned = !state.pinned; }
            };
        }, config);
        await page.goto(origin + '/#/main/message');
        const mount = slug => page.evaluate(async id => {
            const mod = await import('/plugins/' + id + '/renderer.js');
            window.moduleUnderTest = mod;
            await mod.onSettingWindowCreated(document.getElementById('settings'));
        }, slug);
        return { page, requests, mount };
    }

    async function mountManager(page) {
        await page.evaluate(async () => {
            const { Switch } = await import('/framework/components/elements/switch.js');
            customElements.define('setting-switch', Switch);
            const { initView } = await import('/framework/settings/renderer.js');
            await initView(document.getElementById('settings'));
        });
    }

    await t.test('opening a plugin mounts settings once in a visible panel and recreates them after host navigation', async t => {
        const { page } = await fixture(t);
        for (const name of ['layers', 'default']) {
            await page.route('local://root/src/common/static/' + name + '.svg', route =>
                route.fulfill({ contentType: 'image/svg+xml', path: path.join(root, 'src/common/static', name + '.svg') }));
        }
        await page.evaluate(async () => {
            document.body.innerHTML = '<div class="setting-tab"><div class="nav-item"><i class="q-icon"></i><span class="name">通用</span></div></div><div class="setting-main"><h1 class="setting-title"></h1><div class="setting-main__content"><div class="q-scroll-view">通用内容</div></div></div>';
            const { Runtime } = await import('/src/renderer/runtime.js');
            window.calls = 0;
            window.notes = [];
            LiteLoader.api.diagnostics = { report: async (...note) => notes.push(note) };
            const register = (slug, fn) => Runtime.registerPlugin({ manifest: { name: slug, slug } }, { onSettingWindowCreated: fn });
            register('sample', view => {
                calls++;
                if (!window.configReady || !view.isConnected || !view.getClientRects().length) throw Error('配置未就绪或面板未挂载');
                setTimeout(() => view.append('插件选项'), 30);
            });
            location.hash = '#/setting';
            await import('/src/renderer/triggers/renderer.js');
            register('failure', async () => { throw Error('测试错误'); });
            register('empty', view => { view.innerHTML = '<div><style>.empty { color: inherit }</style></div>'; });
        });
        assert.equal(await page.evaluate(() => calls), 0);
        await page.evaluate(() => { window.configReady = true; });
        const open = slug => page.locator('.nav-item[data-slug="' + slug + '"]').click();
        await open('sample');
        await expect(page.getByText('插件选项')).toBeVisible();
        await page.getByText('通用', { exact: true }).first().click();
        await expect(page.getByText('通用内容')).toBeVisible();
        await open('sample');
        assert.equal(await page.evaluate(() => calls), 1);
        await open('failure');
        await expect(page.getByText(/设置页加载失败：测试错误/)).toBeVisible();
        assert.deepEqual(await page.evaluate(() => notes), [['failure', 'renderer', '测试错误']]);
        await open('empty');
        await expect(page.getByRole('button', { name: '重新载入设置窗口' })).toBeVisible();
        await page.evaluate(() => { location.hash = '#/main'; });
        await expect(page.locator('[data-slug="sample"]')).toHaveCount(0);
        await page.evaluate(() => { location.hash = '#/setting'; });
        await open('sample');
        await expect(page.getByText('插件选项')).toBeVisible();
        assert.equal(await page.evaluate(() => calls), 2);
    });

    await t.test('settings lists reuse separators and styles across edits, nesting and reconnection', async t => {
        const { page } = await fixture(t);
        await page.route('**/_upper_/resource/icons/arrow_down_24.svg', route => route.fulfill({ contentType:'image/svg+xml', body:'<svg xmlns="http://www.w3.org/2000/svg"/>' }));
        const result = await page.evaluate(async () => {
            const { List } = await import('/framework/components/elements/list.js');
            const { Divider } = await import('/framework/components/elements/divider.js');
            const { Item } = await import('/framework/components/elements/item.js');
            customElements.define('setting-item', Item);
            customElements.define('setting-divider', Divider);
            customElements.define('setting-list', List);
            const list = new List(), nested = new List(), a = new Item(), b = new Item(), manual = new Divider();
            const next = () => new Promise(resolve => setTimeout(resolve, 0));
            list.setDirection('column'); nested.append(new Item(), new Item()); list.append(a, b, nested);
            document.body.append(list); await next();
            const direct = () => [...list.querySelectorAll(':scope > setting-divider')];
            const original = direct(), inner = nested.querySelector('setting-divider');
            for (let i=0; i<20; i++) { list.setTitle('列表 ' + i); list.setActive(i % 2 === 0); }
            await next();
            const stable = direct().length === 2 && original.every((d,i) => direct()[i] === d) && nested.querySelector('setting-divider') === inner;
            const sameStyles = a.shadowRoot.adoptedStyleSheets[0] === b.shadowRoot.adoptedStyleSheets[0];
            list.setCollapsible(true); list.setDirection('row'); await next();
            const collapsed = direct().length === 3 && direct()[0] === list.firstElementChild && a.getDirection() === 'column';
            list.remove(); list.setCollapsible(false); b.remove(); nested.before(manual);
            document.body.append(list); await next();
            const preserved = direct().length === 1 && direct()[0] === manual && nested.querySelector('setting-divider') === inner;
            manual.remove(); const added = new Item(); list.prepend(added); await next();
            const changed = direct().length === 2 && direct().every(d => d.getDirection() === 'column');
            return {stable,sameStyles,collapsed,preserved,changed};
        });
        assert.deepEqual(result,{stable:true,sameStyles:true,collapsed:true,preserved:true,changed:true});
    });

    await t.test('two settings windows preserve each other’s plugin and global controls', async t => {
        const { createProfileStore } = require('../src/main/store.js');
        const profile = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'bl-settings-'));
        t.after(() => fs.rmSync(profile, { recursive: true, force: true }));
        const store = createProfileStore({ profile, plugins: path.join(profile, 'plugins'), data: path.join(profile, 'data') }, assert.fail);
        const plugin = { manifest: { name: 'Fixture', slug: 'fixture', version: '1', description: '' }, disabled: false, status: 'ready' };
        const windows = [];
        for (let i = 0; i < 2; i++) {
            const { page } = await fixture(t);
            await page.exposeFunction('getStatus', () => ({ config: store.coreConfig(), plugins: { fixture: plugin }, operations: store.operations(), safeMode: false }));
            await page.exposeFunction('setConfig', (slug, config) => store.setPluginConfig(slug, config));
            await page.exposeFunction('setEnabled', (slug, enabled) => store.setEnabled(slug, enabled));
            await page.exposeFunction('setGlobalEnabled', enabled => store.setGlobalEnabled(enabled));
            await page.evaluate(async () => {
                const api = LiteLoader.api;
                api.status = getStatus;
                api.config.set = setConfig;
                api.plugin = { setEnabled, setGlobalEnabled };
            });
            await mountManager(page);
            await expect(page.getByRole('switch', { name: '全局加载' })).toBeChecked();
            windows.push(page);
        }
        await windows[0].getByRole('switch', { name: '启用 Fixture' }).click();
        await expect(windows[0].getByRole('switch', { name: '启用 Fixture' })).not.toBeChecked();
        await windows[1].getByRole('switch', { name: '全局加载' }).click();
        await expect(windows[1].getByRole('switch', { name: '全局加载' })).not.toBeChecked();
        assert.equal(store.coreConfig().enable_plugins, false);
        assert.deepEqual(store.coreConfig().disabled_plugins, ['fixture']);
    });

    await t.test('manager lists only installed plugins and keeps queued installs in recovery', async t => {
        const { page } = await fixture(t);
        await page.setViewportSize({ width: 680, height: 820 });
        await page.emulateMedia({ colorScheme: 'dark' });
        await page.addStyleTag({ content: `
            body { margin: 0; background: #292929; color-scheme: dark; --text_primary: #eeeeee; --text_secondary: #b6b6b6;
                --brand_standard: #7267a9; --on_brand_primary: white; --fill_light_primary: #343434; --fill_standard_primary: #686868; --icon_white: #fff; }
            body :is(h2,h3,p,dt,dd,summary,button) { margin: 0 !important; font-size: 9px !important; line-height: 1 !important; }
        ` });
        await page.evaluate(() => {
            const plugin = { manifest: { slug: 'fixture', name: '示例插件', version: '1.2.0', description: '用于交互验收的本地插件。' }, disabled: false, status: 'ready' };
            const state = window.manager = {
                status: { plugins: { fixture: plugin }, versions: { liteloader: '1.5.0-beta.2', qqnt: '9.9.23-42086', electron: '37.1.0', node: '22.16.0' },
                    metrics: { initializationMs: 167.07 }, diagnostics: [], config: { enable_plugins: true, disabled_plugins: [] },
                    safeMode: false, os: { platform: 'win32' }, path: { profile: '/test/profile' }, operations: { pending: { staged: { type: 'install', version: '2.1' } }, backups: {}, errors: [] } },
                catalogReads: 0, installs: 0, opened: []
            };
            window.LiteLoader.api = {
                status: async () => structuredClone(state.status),
                catalog: { list: async () => { state.catalogReads++; return { plugins: [] }; } },
                market: {
                    list: async () => ({ plugins: [
                        { slug: 'new', name: '市场主题', version: '1', description: '调整窗口配色。', category: '主题美化', authors: ['示例作者'], dependencies: [], platform: ['win32'], sha256: 'a'.repeat(64) },
                        { slug: 'fixture', name: '本机版本', version: '2', description: '使用本机设置。', category: '效率工具', authors: ['示例作者'], dependencies: [], platform: ['win32'] }
                    ], categories: ['主题美化', '效率工具', '聊天消息'], submissionURL: 'https://plugins.test.invalid/marketplace/', warning: '' }),
                    install: async (slug, digest) => {
                        if (slug !== 'new' || digest !== 'a'.repeat(64)) throw new Error('上架版本不匹配');
                        state.status.operations.pending[slug] = { type: 'install', version: '1' };
                        return true;
                    }
                },
                plugin: {
                    chooseInstall: async () => { state.installs++; return null; },
                    reload: async () => ({ restartRequired: ['示例插件'] }),
                    delete: async (slug, flags) => { state.status.operations.pending[slug] = { type: 'remove', plugin: flags[0], data: flags[1] }; return true; },
                    cancel: async slug => { delete state.status.operations.pending[slug]; return true; }
                },
                openPath: async file => { state.opened.push(file); return true; }
            };
        });
        await mountManager(page);
        const installed = page.getByRole('tab', { name: '已安装' });
        const reload = page.getByRole('button', { name: '重载插件' });
        await reload.click();
        await expect(page.getByText('请正常重启 QQ 以应用以下插件的变更：示例插件')).toBeVisible();
        const diagnostics = page.getByRole('tab', { name: '诊断与恢复' });
        await expect(installed).toHaveAttribute('aria-selected', 'true');
        await expect(page.getByRole('tab')).toHaveText(['已安装', '插件市场', '诊断与恢复']);
        await expect(page.getByRole('tabpanel').getByRole('article')).toHaveCount(1);
        await expect(page.getByRole('tabpanel').getByText('staged')).toHaveCount(0);
        await expect(page.getByRole('heading', { name: '本机插件 1' })).toBeVisible();
        await expect(page.getByRole('button', { name: '卸载并删除数据…' })).toHaveCount(0);
        const manage = page.getByRole('button', { name: '管理 示例插件' });
        await manage.click();
        await expect(page.getByRole('button', { name: '卸载并删除数据…' })).toBeVisible();
        await manage.press('Escape');
        await expect(manage).toBeFocused();
        await manage.click();
        await page.getByRole('button', { name: '卸载并保留数据' }).click();
        await expect(page.getByText('待生效', { exact: true })).toBeVisible();
        await expect(page.getByRole('button', { name: '取消待生效操作' })).toBeVisible();
        await page.getByRole('button', { name: '取消待生效操作' }).click();
        await expect(page.getByText('已取消待生效操作。')).toBeVisible();

        await installed.press('End');
        await expect(diagnostics).toBeFocused();
        await expect(page.getByText('已取消待生效操作。')).toBeHidden();
        await expect(page.getByText('暂无框架错误')).toHaveCSS('font-size', '18px');
        await expect(page.getByText('9.9.23-42086')).toBeVisible();
        await expect(page.getByText('BETTERLOADER_SAFE_MODE=1', { exact: true })).toBeHidden();
        await page.locator('summary').press('Enter');
        await expect(page.getByText('BETTERLOADER_SAFE_MODE=1', { exact: true })).toBeVisible();
        await page.getByRole('button', { name: '打开数据目录' }).click();
        await page.getByRole('button', { name: '安装本地插件' }).click();
        await expect(page.locator('.feedback')).toBeHidden();
        assert.deepEqual(await page.evaluate(() => [manager.catalogReads, manager.installs, manager.opened]), [0, 1, ['/test/profile']]);

        await expect(page.getByRole('heading', { name: '待生效操作' })).toBeVisible();
        await expect(page.getByText('staged', { exact: true })).toBeVisible();
        await page.getByRole('button', { name: '取消待生效操作' }).click();
        await expect(page.getByRole('heading', { name: '待生效操作' })).toBeHidden();

        await diagnostics.press('ArrowLeft');
        const market = page.getByRole('tab', { name: '插件市场' });
        await expect(market).toBeFocused();
        await expect(page.getByText('通过 PR 投稿', { exact: true })).toHaveCount(0);
        await expect(page.getByRole('button', { name: '已安装 本机版本' })).toBeDisabled();
        const filters = page.getByRole('group', { name: '插件分类' });
        const all = filters.getByRole('button', { name: '全部', exact: true });
        const theme = filters.getByRole('button', { name: '主题美化', exact: true });
        const productivity = filters.getByRole('button', { name: '效率工具', exact: true });
        await expect(all).toHaveAttribute('aria-pressed', 'true');
        await expect(all).toHaveText('全部2');
        await filters.getByRole('button', { name: '聊天消息' }).click();
        await expect(page.getByText('该分类暂无插件。')).toBeVisible();
        await theme.focus(); await theme.press('Enter');
        await expect(theme).toBeFocused();
        await expect(theme).toHaveAttribute('aria-pressed', 'true');
        await expect(page.getByRole('tabpanel').getByRole('article')).toHaveCount(1);
        const marketSearch = page.getByRole('searchbox', { name: '搜索市场插件' });
        await marketSearch.fill('本机');
        await expect(theme).toHaveText('主题美化0');
        await expect(productivity).toHaveText('效率工具1');
        await expect(page.getByText('没有匹配的市场插件。')).toBeVisible();
        await all.click();
        await expect(page.getByRole('button', { name: '已安装 本机版本' })).toBeDisabled();
        await marketSearch.fill('');
        await theme.click();
        await page.getByRole('button', { name: '刷新市场' }).click();
        await expect(theme).toHaveAttribute('aria-pressed', 'true');
        await expect(page.getByRole('tabpanel').getByRole('article')).toHaveCount(1);
        await page.getByRole('button', { name: '安装 市场主题' }).click();
        await expect(page.getByRole('button', { name: '待生效 市场主题' })).toBeDisabled();
        await market.press('ArrowLeft');
        await expect(installed).toBeFocused();
        const search = page.getByRole('searchbox', { name: '搜索已安装插件' });
        await search.fill('不存在');
        await expect(page.getByText('没有匹配的插件。')).toBeVisible();
        await search.fill('fixture');
        await expect(page.getByRole('heading', { name: '示例插件' })).toBeVisible();
        await diagnostics.click();
        await page.evaluate(() => {
            manager.status.safeMode = true;
            manager.status.operations.errors.push({ slug: 'fixture', message: '等待恢复的事务' });
        });
        await page.getByRole('button', { name: '刷新' }).click();
        await expect(page.getByText('1 条诊断记录')).toBeVisible();
        await expect(page.getByText('等待恢复的事务')).toBeVisible();
        await expect(reload).toBeDisabled();
        await installed.click();
        await expect(page.getByRole('switch', { name: '全局加载' })).toBeDisabled();
        await expect(page.getByRole('switch', { name: '启用 示例插件' })).toBeDisabled();
        await page.setViewportSize({ width: 360, height: 740 });
        const overflow = await page.locator('.workspace').evaluate(el => el.scrollWidth - el.clientWidth);
        assert.ok(overflow <= 1, 'Settings overflow: ' + overflow);
    });

    await t.test('Brevity: keyboard collapse, one control and automatic recovery after title bar removal', async t => {
        const { page, mount } = await fixture(t);
        await mount('brevity-btn');
        const button = page.locator('#bl-brevity-toggle');
        await expect(button).toHaveCount(1);
        await page.evaluate(() => { for (let i = 0; i < 100; i++) moduleUnderTest.onVueComponentMount(); });
        await button.focus(); await page.keyboard.press('Space');
        await expect(button).toHaveAttribute('aria-expanded', 'false');
        await expect(page.locator('.sidebar')).toBeHidden();
        await page.evaluate(() => document.querySelector('.window-control-area').remove());
        await expect(page.locator('.sidebar')).toBeVisible();
        await page.getByLabel('隐藏会员入口').uncheck();
        await page.getByRole('button', { name: '保存设置' }).click();
        await expect(page.locator('.vip-entry')).toBeVisible();
        await expect(page.locator('#bl-brevity')).toHaveCount(1);
    });

    for (const platform of ['linux', 'darwin']) {
        await t.test(platform + ' native title bar keeps plugin actions accessible when the sidebar is collapsed', async t => {
            const { page, mount } = await fixture(t);
            await page.evaluate(platform => {
                LiteLoader.os.platform = platform;
                document.querySelector('.window-control-area').remove();
                const app = document.createElement('div');
                app.id = 'app';
                document.body.append(app);
                app.append(document.querySelector('.container'));
            }, platform);
            await mount('brevity-btn'); await mount('window_on_top');
            const actions = page.getByRole('group', { name: '窗口操作' });
            await expect(actions).toHaveCount(1);
            await actions.getByRole('button', { name: '展开或收起侧栏' }).click();
            await expect(page.locator('.sidebar')).toBeHidden();
            await actions.getByRole('button', { name: '当前窗口置顶' }).click();
            await expect(actions.getByRole('button', { name: '当前窗口置顶' })).toHaveAttribute('aria-pressed', 'false');
            await actions.getByRole('button', { name: '展开或收起侧栏' }).click();
            await expect(page.locator('.sidebar')).toBeVisible();
        });
    }

    await t.test('Custom CSS: recover a rejected stored rule, report save failures, clear explicitly', async t => {
        const invalid = '#sample {cursor: crosshair}';
        const { page, mount } = await fixture(t, { custom_css: { css: invalid } });
        await mount('custom_css');
        const input = page.locator('#settings textarea'), save = page.getByRole('button', { name: '保存设置' });
        await expect(input).toHaveValue(invalid);
        await expect(page.getByRole('status')).toContainText('已跳过旧样式');
        await input.fill('@media (min-width: 10px) { #sample { color:#123456; padding-block:4px } }');
        await save.click();
        await expect(page.locator('#sample')).toHaveCSS('color', 'rgb(18, 52, 86)');
        await input.fill(invalid); await save.click();
        await expect(page.getByRole('status')).toContainText('不支持');
        assert.equal(await page.evaluate(() => fixture.writes), 1);
        await page.evaluate(() => fixture.canWrite = false);
        await input.fill('#sample{color:#fff}'); await save.click();
        await expect(page.getByRole('status')).toContainText('未写入');
        await expect(page.locator('#sample')).toHaveCSS('color', 'rgb(18, 52, 86)');
        await page.evaluate(() => fixture.canWrite = true);
        await input.fill(''); await save.click(); await expect(page.locator('#bl-custom-css')).toHaveCount(0);
    });

    await t.test('Esc: editor, composition, modifiers, nested dialogs, native menu and visible back action', async t => {
        const slug = 'LiteLoaderQQNT-Esc-Shortcut-Key';
        const { page, mount } = await fixture(t, { [slug]: { hideWindow: true } });
        await mount(slug);
        const result = await page.evaluate(() => {
            const key = (target, options = {}) => !target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, composed: true, ...options }));
            const editor = document.createElement('div'); editor.contentEditable = 'plaintext-only'; document.body.append(editor);
            const ignored = [key(editor), key(document.body, { isComposing: true }), key(document.body, { repeat: true }), key(document.body, { ctrlKey: true })];
            const menu = document.createElement('div'); menu.setAttribute('role', 'menu'); menu.textContent = 'menu'; document.body.append(menu);
            ignored.push(key(document.body)); menu.remove();
            const native = document.createElement('dialog'); document.body.append(native); native.showModal(); ignored.push(key(document.body)); native.close(); native.remove();
            const activated = [];
            for (const name of ['outer','top']) {
                const dialog = document.createElement('div'); dialog.setAttribute('role','dialog');
                const close = document.createElement('button'); close.setAttribute('aria-label','关闭'); close.textContent = name;
                close.onclick = () => { activated.push(name); dialog.remove(); };
                dialog.append(close); document.body.append(dialog);
            }
            const actions = [key(document.body), key(document.body)];
            const header = document.createElement('header'); header.className = 'chat-header';
            const back = document.createElement('button'); back.textContent = '返回'; back.setAttribute('aria-label','返回');
            back.onclick = () => { activated.push('back'); header.remove(); }; header.append(back); document.body.append(header);
            actions.push(key(document.body), key(document.body));
            return { ignored, actions, activated, hides: fixture.hides };
        });
        assert.deepEqual(result, { ignored: Array(6).fill(false), actions: Array(4).fill(true), activated: ['top','outer','back'], hides: 1 });
    });

    await t.test('MSpring changes only variables, selects readable ink and preserves custom CSS priority', async t => {
        const { page, requests, mount } = await fixture(t, { custom_css: { css: ':root{--theme-color:#112233}' } });
        await mount('custom_css'); await mount('mspring-theme');
        const color = page.locator('input[type=color]');
        for (const [value, ink] of [['#ff0000', '#000'], ['#000010', '#fff']]) {
            await color.fill(value);
            await page.locator('input[type=number]').fill('0');
            await page.getByRole('button', { name: '保存设置' }).click();
            await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--on-theme-text-color').trim())).toBe(ink);
            await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--theme-color').trim())).toBe('#112233');
        }
        assert.equal(requests.filter(url => url.endsWith('/theme.css')).length, 1);
        assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--background-color-light').trim()), 'rgba(255,255,255,0)');
    });

    await t.test('QR: no startup decoder, known bitmap via picker and Alt-right-click, text only', async t => {
        const { page, requests, mount } = await fixture(t);
        await mount('qr_code');
        const decoder = () => requests.filter(url => url.endsWith('/jsQR.mjs')).length;
        assert.equal(decoder(), 0);
        const input = page.locator('input[type=file]');
        await input.setInputFiles({ name: 'qr.png', mimeType: 'image/png', buffer: png });
        const dialog = page.getByRole('dialog');
        await expect(dialog.getByRole('textbox')).toHaveValue(content);
        assert.equal(await page.evaluate(() => window.jsQR), undefined);
        await expect(dialog.getByRole('link')).toHaveCount(0);
        await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0);
        const ordinary = await page.evaluate(async () => {
            const image = new Image(); image.id = 'qr'; image.src = '/code.png'; document.body.append(image); await image.decode();
            return image.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
        });
        assert.equal(ordinary, true);
        const consumed = await page.locator('#qr').evaluate(el => !el.dispatchEvent(new MouseEvent('contextmenu', { altKey: true, button: 2, bubbles: true, cancelable: true, composed: true })));
        assert.equal(consumed, true);
        await expect(dialog.getByRole('textbox')).toHaveValue(content);
        await dialog.getByRole('button', { name: '关闭' }).click();
        await input.setInputFiles({ name: 'not-image.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
        await expect(dialog.getByRole('textbox')).toHaveValue(/请选择 PNG/);
        assert.equal(decoder(), 1);
    });

    await t.test('Pin: native initial state, one in-flight toggle, and sync on focus', async t => {
        const { page, mount } = await fixture(t);
        await mount('window_on_top');
        const bar = page.locator('.window-control-area button'), settings = page.locator('#settings button');
        await expect(bar).toHaveAttribute('aria-pressed','true'); await expect(settings).toHaveAttribute('aria-pressed','true');
        await page.evaluate(() => { fixture.holdToggle = true; for (let i=0; i<20; i++) moduleUnderTest.onVueComponentMount(); });
        await settings.click(); await expect(bar).toBeDisabled();
        await bar.dispatchEvent('click'); await page.evaluate(() => fixture.release());
        await expect(bar).toHaveAttribute('aria-pressed','false'); await expect(settings).toHaveAttribute('aria-pressed','false');
        assert.equal(await page.evaluate(() => fixture.toggles), 1);
        await page.evaluate(() => { fixture.pinned = true; window.dispatchEvent(new Event('focus')); });
        await expect(bar).toHaveAttribute('aria-pressed','true'); await expect(bar).toHaveCount(1);
    });

    await t.test('all six share one window and repeatedly replace the settings view', async t => {
        const { page, mount } = await fixture(t);
        for (const name of [...names, ...names.toReversed()]) {
            await mount(name);
            await expect(page.locator('#settings h2')).toHaveCount(1);
        }
        await expect(page.locator('.window-control-area button')).toHaveCount(2);
        await expect(page.locator('#bl-mspring-sheet')).toHaveCount(1);
        await expect(page.locator('#bl-brevity')).toHaveCount(1);
    });
});
