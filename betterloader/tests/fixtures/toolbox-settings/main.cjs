// Usage: electron tests/fixtures/toolbox-settings/main.cjs <lite_tools_v4.zip> [--original | --running-main | --saved-config]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const vm = require('node:vm');
const { app, BrowserWindow, ipcMain, net, protocol, session } = require('electron');
const root = path.resolve(__dirname, '../../..');
const { createProfileStore } = require(path.join(root, 'src/main/store.js'));
const { ConfigStore } = require(path.join(root, 'src/core/config.js'));
const { resolveResource } = require(path.join(root, 'src/core/resource.js'));
const { unpackPlugin } = require(path.join(root, 'src/core/plugin-package.js'));

const zip = process.argv[2];
const original = process.argv.includes('--original');
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-toolbox-settings-'));
const profile = path.join(temporary, 'profile');
const paths = { root, profile, plugins: path.join(profile, 'plugins'), data: path.join(profile, 'data') };
const store = createProfileStore(paths, (error) => { throw error; });
app.setPath('userData', path.join(temporary, 'electron'));
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('fetch-schemes', 'local');
protocol.registerSchemesAsPrivileged([
    { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
    { scheme: 'local', privileges: { supportFetchAPI: true, corsEnabled: true, stream: true } }
]);
app.on('window-all-closed', () => {});

async function check() {
    const digest = createHash('sha256').update(fs.readFileSync(zip)).digest('hex');
    const release = require(path.join(root, 'catalog/market-sources.json'))['xiyuesaves/LiteLoaderQQNT-lite_tools'];
    assert.equal(digest, release.sha256);
    if (original) {
        const target = path.join(paths.plugins, 'lite_tools');
        fs.mkdirSync(target);
        await unpackPlugin(zip, target);
    } else {
        await store.stagePlugin(zip);
        assert.deepEqual(store.applyPending().errors, []);
    }
    const { plugins, order } = store.plan(process.platform, false);
    assert.equal(plugins.lite_tools.status, 'ready');
    const diagnostics = [];
    const owned = new Set();
    ipcMain.on('fixture:snapshot', event => {
        event.returnValue = owned.has(event.sender) ? { path:paths, os:{platform:process.platform}, plugins, pluginOrder:order } : null;
    });
    const config = new ConfigStore(paths.data);
    const savedProfile = process.argv.includes('--saved-config');
    if (savedProfile) config.write('lite_tools', {
        qContextMenu:{wordSearch:{searchUrl:'https://example.invalid/previous'}},
        preservedField:{enabled:true}
    });
    let mainWrites = 0, installCloseGuard;
    if (process.argv.includes('--running-main')) {
        ipcMain.on('LiteLoader.lite_tools.getOptions', event => { event.returnValue = {}; });
        ipcMain.on('LiteLoader.lite_tools.setOptions', () => { throw Error('设置被写入未初始化的主进程'); });
    } else {
        // Run the published configuration owner with its real IPC handlers,
        // separately from the plugin's chat, native and network modules.
        const plugin = plugins.lite_tools;
        const bundle = fs.readFileSync(plugin.path.injects.main, 'utf8');
        const begin = bundle.indexOf('// src/main_modules/userConfig.js');
        const end = bundle.indexOf('// src/main_modules/initMain.js', begin);
        assert.ok(begin >= 0 && end > begin);
        const template = JSON.parse(fs.readFileSync(path.join(plugin.path.plugin, 'src/config/configTemplate.json')));
        const owner = vm.createContext({
            require: name => { assert.equal(name,'fs'); return fs; },
            import_fs2:fs, import_path:path, import_electron2:{ipcMain}, require_configTemplate:() => template,
            LiteLoader:{plugins,api:{config:{get:config.read.bind(config),set:(slug,value) => {
                mainWrites++; return config.write(slug,value);
            }}}},
            globalBroadcast:(channel,value) => { for (const contents of owned) if (!contents.isDestroyed()) contents.send(channel,value); }
        });
        vm.runInContext(bundle.slice(begin,end), owner);
        if (!original) {
            const guardBegin = bundle.indexOf('let quitRequestedAt =');
            const guardEnd = bundle.indexOf('// src/main_modules/findEvent.js',guardBegin);
            assert.ok(guardBegin >= 0 && guardEnd > guardBegin);
            installCloseGuard = vm.runInNewContext(bundle.slice(guardBegin,guardEnd) + '\npreventEscape', {
                require:name => { assert.equal(name,'electron'); return {app}; }, performance,
                escapeProtectionEnabled:vm.runInContext('escapeProtectionEnabled', owner)
            });
        }
    }
    for (const [name, handler] of [['get',config.read.bind(config)], ['set',config.writeAsync.bind(config)]]) {
        ipcMain.handle('fixture:config:' + name, (event, slug, value) => {
            assert.ok(owned.has(event.sender));
            assert.equal(slug, 'lite_tools');
            return handler(slug, value);
        });
    }
    ipcMain.handle('fixture:report', (event, message) => { assert.ok(owned.has(event.sender)); diagnostics.push(message); });
    const ses = session.fromPartition('settings-audit');
    ses.setPermissionRequestHandler((_contents, _permission, reply) => reply(false));
    ses.setPermissionCheckHandler(() => false);
    ses.webRequest.onBeforeRequest((request, reply) => reply({ cancel: !/^(app|local):/.test(request.url) }));
    ses.protocol.handle('local', async request => {
        const file = resolveResource(request.url, paths, [paths.data], [path.join(root, 'src'), plugins.lite_tools.path.plugin]);
        const result = await net.fetch(file);
        const headers = new Headers(result.headers); headers.set('access-control-allow-origin', 'app://.');
        return new Response(result.body, { status:result.status, headers });
    });
    ses.protocol.handle('app', () => new Response(
        '<meta charset=utf-8><div id="app"><div class="setting-tab"><div class="nav-item"><span class="name">通用</span></div></div>' +
        '<div class="setting-main"><h1 class="setting-title"></h1><div class="setting-main__content"><div class="q-scroll-view"></div></div></div></div>',
        { headers: { 'content-type':'text/html;charset=utf-8' } }
    ));
    async function openWindow() {
        const win = new BrowserWindow({ show:false, skipTaskbar:true, webPreferences:{
            partition:'settings-audit', sandbox:true, contextIsolation:true, nodeIntegration:false, preload:path.join(__dirname,'preload.cjs')
        } });
        owned.add(win.webContents);
        win.webContents.setWindowOpenHandler(() => ({ action:'deny' }));
        win.webContents.on('will-navigate', event => event.preventDefault());
        await win.loadURL('app://./renderer/index.html#/setting/settings/common');
        await win.webContents.executeJavaScript(`(async () => {
            window.failures = [];
            addEventListener('error', e => failures.push(e.message));
            addEventListener('unhandledrejection', e => failures.push(String(e.reason?.message || e.reason)));
            const { start } = await import('local://root/src/renderer.js');
            await start([]);
            document.querySelector('[data-slug="lite_tools"]').click();
        })()`);
        return win;
    }
    const first = await openWindow();
    if (original) {
        await waitFor(() => first.webContents.executeJavaScript('window.failures.some(m => m.includes("console"))'));
        assert.equal(await first.webContents.executeJavaScript("!!document.querySelector('.tab-view.lite_tools h1')"), false);
        console.log('原包：账号配置始终为空时，设置入口报错且没有标题。');
        first.destroy();
        return;
    }
    const form = "document.querySelector('.tab-view.lite_tools .search-url')";
    await waitFor(() => first.webContents.executeJavaScript("!!(" + form + ")"));
    const before = await first.webContents.executeJavaScript(form + '.value');
    if (savedProfile) assert.equal(before,'https://example.invalid/previous');
    const testValue = 'https://example.invalid/toolbox-settings-fixture';
    await first.webContents.executeJavaScript(`(() => {
        const input = ${form}; input.value = ${JSON.stringify(testValue)};
        input.dispatchEvent(new Event('input', { bubbles:true }));
    })()`);
    const saved = () => new ConfigStore(paths.data).read('lite_tools').qContextMenu?.wordSearch?.searchUrl;
    await waitFor(() => saved() === testValue);
    assert.notEqual(before, testValue);
    assert.deepEqual(await first.webContents.executeJavaScript('window.failures'), []);
    first.destroy();
    const second = await openWindow();
    await waitFor(() => second.webContents.executeJavaScript(`(${form})?.value === ${JSON.stringify(testValue)}`));
    assert.equal(await second.webContents.executeJavaScript("document.querySelector('.tab-view.lite_tools h1').textContent"), '功能');
    assert.deepEqual(await second.webContents.executeJavaScript('window.failures'), []);
    assert.deepEqual(diagnostics, []);
    const chat = new BrowserWindow({ show:false, skipTaskbar:true, webPreferences:{
        partition:'settings-audit', sandbox:true, contextIsolation:true, nodeIntegration:false, backgroundThrottling:false, preload:path.join(__dirname,'preload.cjs')
    } });
    owned.add(chat.webContents);
    await chat.loadURL('app://./renderer/index.html#/main/message');
    await chat.webContents.executeJavaScript(`(async () => {
        document.body.innerHTML = '<aside class="sidebar"><i class="q-badge__red" id="badge">·</i></aside>' +
            '<div class="recent-contact-list"><div class="recent-contact-item"><img id="avatar"><span class="item__title" id="title">测试会话</span>' +
            '<span class="summary-bubble" id="badgeInfo"><span class="q-badge-num" id="count">99+</span></span></div></div>' +
            '<div class="user-name"><span class="vip-name" id="vip" style="color:red;background-image:linear-gradient(red,blue)">测试昵称</span>' +
            '<i class="q-tag q-tag--grey" id="level">LV1</i><i class="q-tag q-tag--purple" id="tag">自定义</i><i class="q-tag q-tag--blue" id="admin">管理员</i></div>' +
            '<div class="sticker-bar" id="recommend"></div><div class="menu-stickers-panel"><button title="GIF热图" id="gifs">GIF热图</button></div>' +
            '<div id="unrelated" class="q-tag">正文标签</div>' +
            '<div class="chat-msg-area" id="scroller" style="height:60px;overflow:auto"><article style="height:400px;display:flex">' +
            '<span class="avatar-span" id="floating" style="height:16px">头像</span></article><div class="message-content" id="text">正文</div></div>' +
            '<div class="chat-header"><button id="back" aria-label="返回消息列表">返回</button></div>' +
            '<div class="two-col-layout"><aside class="two-col-layout__aside">列表</aside><main style="display:none" class="two-col-layout__main" id="pane">聊天</main></div>' +
            '<div class="ml-list" id="thread"></div>';
        for (const uid of ['u_a','u_a','u_b','u_b','', '']) {
            const row = document.createElement('div'); row.className = 'ml-item';
            if (uid) row.dataset.senderUid = uid;
            row.innerHTML = '<span class="avatar-span"></span><span class="user-name">同名样本</span><span class="message__timestamp">12:00</span><div class="message-content">样本文本</div>';
            document.getElementById('thread').append(row);
        }
        window.keys = 0;
        document.addEventListener('keydown',e => { if (e.key === 'Escape') keys++; });
        document.getElementById('back').onclick = e => e.target.remove();
        window.moves = 0;
        document.getElementById('scroller').addEventListener('pointermove', () => moves++);
        window.gesture = id => {
            const target = document.getElementById(id);
            for (const [event,x] of [['pointerdown',0],['pointermove',10],['pointerup',10]]) {
                target.dispatchEvent(new PointerEvent(event,{bubbles:true,cancelable:true,pointerType:'mouse',button:0,buttons:event === 'pointerup' ? 0 : 1,clientX:x}));
            }
        };
        const {resourceURL} = await import('local://root/src/renderer/plugin-ui.js');
        const base = LiteLoader.plugins.lite_tools.path.plugin + '/src/render_modules/';
        const {installAppearance} = await import(resourceURL(base + 'betterloader-appearance.mjs'));
        const {readAppearanceOptions, updateOptions} = await import(resourceURL(base + 'options.js'));
        installAppearance(readAppearanceOptions, updateOptions);
    })()`);
    const cases = [
        ['message.onlyAvatar','title'], ['message.disabledBadge','badge'], ['message.removeVipName','vip'],
        ['disableQtag.level','level'], ['disableQtag.title','tag'], ['disableQtag.all','admin'],
        ['message.disabledSticker','recommend'], ['message.disabledHotGIF','gifs']
    ];
    for (const [key,id] of cases) {
        const selector = '.tab-view.lite_tools [data-config="' + key + '"]';
        const toggle = () => second.webContents.executeJavaScript('document.querySelector(' + JSON.stringify(selector) + ').click()');
        const applied = () => chat.webContents.executeJavaScript(id === 'vip' ?
            'getComputedStyle(document.getElementById("vip")).backgroundImage === "none"' :
            'getComputedStyle(document.getElementById(' + JSON.stringify(id) + ')).display === "none"');
        assert.equal(await applied(),false,key + ' starts disabled');
        await toggle();
        await waitFor(applied);
        await waitFor(() => second.webContents.executeJavaScript(
            '!document.querySelector(' + JSON.stringify(selector) + ').closest("li").querySelector("h2").textContent.startsWith("❌")'));
        assert.ok(await chat.webContents.executeJavaScript('["avatar","unrelated"].every(id => getComputedStyle(document.getElementById(id)).display !== "none")'));
        await toggle();
        await waitFor(async () => !await applied());
    }
    await second.webContents.executeJavaScript("document.querySelector('.tab-view.lite_tools .avatarSticky').click()");
    await waitFor(() => chat.webContents.executeJavaScript("getComputedStyle(floating).position === 'sticky'"));
    const offset = () => chat.webContents.executeJavaScript('floating.getBoundingClientRect().top - scroller.getBoundingClientRect().top');
    const beforeScroll = await offset();
    await chat.webContents.executeJavaScript('scroller.scrollTop = 120');
    assert.ok(Math.abs(beforeScroll - await offset()) <= 1, 'avatar stays in the viewport when scrolling a long message');
    await second.webContents.executeJavaScript("document.querySelector('.tab-view.lite_tools .avatar-bottom').click()");
    await waitFor(() => chat.webContents.executeJavaScript("getComputedStyle(floating).alignSelf === 'flex-end'"));
    await second.webContents.executeJavaScript("document.querySelector('.tab-view.lite_tools .avatarSticky').click()");
    await waitFor(() => chat.webContents.executeJavaScript("getComputedStyle(floating).alignSelf !== 'flex-end'"));
    const clickSetting = key => second.webContents.executeJavaScript('document.querySelector(' + JSON.stringify('.tab-view.lite_tools [data-config="' + key + '"]') + ').click()');
    await clickSetting('message.disabledSlideMultipleSelection');
    await waitFor(() => chat.webContents.executeJavaScript("(() => { const before = moves; gesture('scroller'); return before === moves; })()"));
    assert.ok(await chat.webContents.executeJavaScript("(() => { const before = moves; gesture('text'); return moves === before + 1; })()"));
    await clickSetting('message.disabledSlideMultipleSelection');
    await waitFor(() => chat.webContents.executeJavaScript("(() => { const before = moves; gesture('scroller'); return moves === before + 1; })()"));
    const mouseBack = () => chat.webContents.executeJavaScript("document.body.dispatchEvent(new MouseEvent('mouseup',{bubbles:true,cancelable:true,button:3})); !!document.getElementById('back')");
    assert.equal(await mouseBack(),true);
    await clickSetting('message.goBackMainList');
    await waitFor(async () => !await mouseBack());
    await waitFor(() => second.webContents.executeJavaScript("!document.querySelector('[data-config=\"message.goBackMainList\"]').closest('li').querySelector('h2').textContent.startsWith('❌')"));
    await clickSetting('message.removeBubbleLimit');
    await waitFor(() => new ConfigStore(paths.data).read('lite_tools').message.removeBubbleLimit === true);
    await chat.webContents.executeJavaScript("document.getElementById('badgeInfo').title = '未读99+'");
    assert.equal(await chat.webContents.executeJavaScript("document.getElementById('count').dataset.ltUnreadCount"), undefined);
    await chat.webContents.executeJavaScript("document.getElementById('badgeInfo').title = '143 条未读消息'");
    await waitFor(() => chat.webContents.executeJavaScript("document.getElementById('count').dataset.ltUnreadCount === '143'"));
    await chat.webContents.executeJavaScript("document.getElementById('badgeInfo').title = '未读99+'");
    await waitFor(() => chat.webContents.executeJavaScript("!document.getElementById('count').hasAttribute('data-lt-unread-count')"));
    await clickSetting('message.removeBubbleLimit');
    await waitFor(() => new ConfigStore(paths.data).read('lite_tools').message.removeBubbleLimit === false);
    chat.setContentSize(520,600);
    assert.equal(await chat.webContents.executeJavaScript('pane.offsetWidth'), 0);
    await clickSetting('message.unlockMainMinSize');
    await waitFor(() => chat.webContents.executeJavaScript('pane.offsetWidth > 0 && pane.getBoundingClientRect().left >= pane.previousElementSibling.getBoundingClientRect().right - 1'));
    await clickSetting('message.unlockMainMinSize');
    await waitFor(() => chat.webContents.executeJavaScript('pane.offsetWidth === 0'));
    await waitFor(() => new ConfigStore(paths.data).read('lite_tools').message.unlockMainMinSize === false);
    const flag = key => new ConfigStore(paths.data).read('lite_tools').message[key];
    assert.equal(flag('avatarSticky').enabled,false);
    await clickSetting('message.mergeMessage');
    const grouping = () => chat.webContents.executeJavaScript("[...thread.children].map(row => row.dataset.ltGroup || '-')");
    await waitFor(async () => (await grouping()).join() === 'first,last,first,last,-,-');
    assert.ok(await chat.webContents.executeJavaScript("getComputedStyle(thread.children[0].querySelector('.avatar-span')).visibility === 'hidden' && getComputedStyle(thread.children[1].querySelector('.avatar-span')).visibility === 'visible' && getComputedStyle(thread.children[1].querySelector('.message-content')).display !== 'none'"));
    await clickSetting('message.mergeMessageKeepTime');
    await waitFor(() => chat.webContents.executeJavaScript("getComputedStyle(thread.children[1].querySelector('.message__timestamp')).display !== 'none'"));
    await chat.webContents.executeJavaScript("thread.children[1].dataset.senderUid='u_b'");
    await waitFor(async () => (await grouping()).join() === '-,first,middle,last,-,-');
    await clickSetting('message.mergeMessage');
    await waitFor(async () => (await grouping()).every(x=>x==='-'));
    await chat.webContents.executeJavaScript(`(() => {
        const box = document.createElement('div');
        box.id = 'groupScroll'; box.style.cssText = 'height:130px;overflow:auto;border:1px solid';
        thread.before(box); box.append(thread); thread.replaceChildren();
        for (let i = 0; i < 24; i++) {
            const shell = document.createElement('div');
            shell.style.cssText = 'overflow:hidden;contain:layout paint';
            const row = document.createElement('div'); row.className='ml-item'; row.dataset.senderUid='u_fixture';
            row.innerHTML='<div class="message-container" style="display:flex"><span class="avatar-span" style="width:30px;height:30px"><i class="avatar" style="display:block;width:30px;height:30px"></i></span><div><div class="user-name">样本</div><div class="msg-content-container" style="line-height:22px">样本</div></div></div>';
            shell.append(row); thread.append(shell);
        }
        box.scrollIntoView({block:'center'});
        window.avatarInset = () => {
            const picture = box.querySelector('[data-lt-floating] .avatar');
            return picture && Math.round(box.getBoundingClientRect().top + box.clientTop + box.clientHeight - picture.getBoundingClientRect().bottom);
        };
    })()`);
    await clickSetting('message.mergeMessage');
    await second.webContents.executeJavaScript("document.querySelector('.tab-view.lite_tools .avatarSticky').click()");
    await second.webContents.executeJavaScript("document.querySelector('.tab-view.lite_tools .avatar-bottom').click()");
    await waitFor(() => chat.webContents.executeJavaScript("document.documentElement.hasAttribute('data-lt-sticky')"));
    for (const y of [300,205,105,40]) {
        await chat.webContents.executeJavaScript('groupScroll.scrollTop=' + y);
        await waitFor(() => chat.webContents.executeJavaScript('avatarInset() === 6'));
    }
    await second.webContents.executeJavaScript("document.querySelector('.tab-view.lite_tools .avatarSticky').click()");
    await waitFor(() => chat.webContents.executeJavaScript("!thread.querySelector('[data-lt-floating]') && !!thread.querySelector('[data-lt-group]')"));
    await clickSetting('message.mergeMessage');
    await waitFor(() => chat.webContents.executeJavaScript("!thread.querySelector('[data-lt-group]')"));
    await clickSetting('preventEscape');
    const sendEsc = (props={}) => chat.webContents.executeJavaScript('(() => { const e=new KeyboardEvent("keydown",{bubbles:true,cancelable:true,key:"Escape",...'+JSON.stringify(props)+'}); document.body.dispatchEvent(e); return e.defaultPrevented; })()');
    await waitFor(() => sendEsc());
    assert.equal(await sendEsc({isComposing:true}),false);
    assert.equal(await sendEsc({ctrlKey:true}),false);
    await chat.webContents.executeJavaScript("const modal=document.createElement('dialog'); modal.id='modal'; modal.textContent='测试弹窗'; document.body.append(modal); modal.showModal()");
    assert.equal(await sendEsc(),false);
    await chat.webContents.executeJavaScript("document.getElementById('modal').remove()");
    if (installCloseGuard) {
        installCloseGuard(chat);
        const key = {type:'keyDown',key:'Escape'};
        chat.webContents.emit('before-input-event',{},key);
        chat.close();
        assert.equal(chat.isDestroyed(),false);
    }
    await clickSetting('preventEscape');
    await waitFor(async () => !await sendEsc());
    await waitFor(() => new ConfigStore(paths.data).read('lite_tools').preventEscape === false);
    if (savedProfile) assert.deepEqual(new ConfigStore(paths.data).read('lite_tools').preservedField,{enabled:true});
    if (installCloseGuard) {
        const closed = require('node:events').once(chat,'closed');
        chat.webContents.emit('before-input-event',{}, {type:'keyDown',key:'Escape'});
        chat.close(); await closed;
    } else chat.destroy();
    assert.equal(mainWrites > 0, !process.argv.includes('--running-main'));
    second.destroy();
    console.log('修复后：配置保存与回读、显示与交互开关、连续消息分组和 Esc 窗口保护均通过。');
}
async function waitFor(predicate) {
    const end = Date.now() + 7000;
    do { if (await predicate()) return; await new Promise(resolve => setTimeout(resolve, 50)); } while (Date.now() < end);
    throw Error('等待设置页状态超时');
}
app.whenReady().then(check).then(() => app.exit(0), error => { console.error(error); app.exit(1); });
app.on('quit', () => {
    // Chromium can hold its own cache until process exit on Windows.
    fs.rmSync(profile, {recursive:true,force:true});
});
