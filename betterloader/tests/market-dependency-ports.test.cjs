const { test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createCipheriv, createDecipheriv } = require('node:crypto');
const { once } = require('node:events');
const assert = require('node:assert/strict');
const { chromium, expect } = require('@playwright/test');
const { buildMarket } = require('../tools/marketplace.cjs');
const { createMarketplace } = require('../src/main/marketplace.js');
const { createProfileStore } = require('../src/main/store.js');

test('scoped ports install both dependency chains and run their published text and audio contracts', async t => {
    const root = path.resolve(__dirname,'..');
    const temp = fs.mkdtempSync(path.join(os.tmpdir(),'bl-dependency-ports-'));
    t.after(() => fs.rmSync(temp,{recursive:true,force:true}));
    const candidate = path.join(temp,'candidate');
    const slugs = ['euphony-message-model','eencode-text','chronocat-local-engines','chronocat-media-local'];
    for (const slug of slugs) {
        const folder=path.join(candidate,'marketplace/plugins',slug);
        fs.mkdirSync(folder,{recursive:true});
        for (const name of ['listing.json','plugin.zip']) fs.copyFileSync(path.join(root,'marketplace/plugins',slug,name),path.join(folder,name));
    }
    const site = path.join(temp,'pages'), profile = path.join(temp,'profile'), directory = path.join(temp,'bundled');
    fs.mkdirSync(site); fs.mkdirSync(directory);
    fs.writeFileSync(path.join(directory,'index.json'),JSON.stringify({schemaVersion:1,plugins:[]}));
    const catalog=require('../catalog/index.json');
    const files = await buildMarket(candidate,{plugins:catalog.plugins.filter(p=>!p.marketArchive),categories:catalog.categories});
    for (const [name,bytes] of files) {
        const file = path.join(site,name);
        fs.mkdirSync(path.dirname(file),{recursive:true}); fs.writeFileSync(file,bytes);
    }
    const server = (await import('../tools/preview.mjs')).createPreviewServer(site,'/project/');
    let browser;
    try {
        server.listen(0,'127.0.0.1'); await once(server,'listening');
        const store = createProfileStore({profile,plugins:path.join(profile,'plugins'),data:path.join(profile,'data')},assert.fail);
        const status = () => ({ plugins:store.plan('win32',false).plugins,config:store.coreConfig(),operations:store.operations(),os:{platform:'win32'},safeMode:false });
        const market = createMarketplace({directory,endpoint:'http://127.0.0.1:'+server.address().port+'/project/marketplace/',platform:'win32',
            stage:store.stageMarketPlugin,inventory:()=>({plugins:status().plugins,pending:store.operations().pending})});
        const listed = (await market.list()).plugins;
        assert.deepEqual(listed.map(p => p.variantOf).sort(), ['chronocat','chronocat-engine-media','eencode','euphony']);
        assert.ok(listed.every(p => !['chronocat','euphony','eencode','chronocat-engine-media'].includes(p.slug)));
        browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL || (process.platform==='win32'?'msedge':'chromium')});
        const page = await browser.newPage();
        const errors = [];
        page.on('pageerror', e=>errors.push(e.message));
        const origin='https://ports.invalid';
        await page.route('**/*', async route => {
            const u=new URL(route.request().url());
            if (u.origin !== origin) { errors.push('Unexpected network request: '+u.origin); return route.abort(); }
            if (u.pathname === '/') return route.fulfill({contentType:'text/html;charset=utf-8',body:
                '<!doctype html><meta charset="utf-8"><script type="importmap">{"imports":{"local://root/src/renderer/plugin-ui.js":"/src/renderer/plugin-ui.js","local:///fixture/plugins/euphony-message-model/src/index.mjs":"/modules/euphony-message-model/src/index.mjs"}}</script><main id="market"></main><div id="settings"></div>'});
            if (!u.pathname.startsWith('/src/renderer/') && !u.pathname.startsWith('/modules/')) return route.abort();
            const file=u.pathname.startsWith('/modules/') ? path.join(profile,'plugins',u.pathname.slice(9)) : path.join(root,u.pathname);
            return route.fulfill({contentType:file.endsWith('.css')?'text/css':'text/javascript', body:fs.readFileSync(file)});
        });
        await page.exposeFunction('listMarket',()=>market.list());
        await page.exposeFunction('installMarket',(slug,digest)=>market.install(slug,digest));
        await page.exposeFunction('getStatus',status);
        await page.goto(origin+'/');
        await page.evaluate(async()=>{
            window.LiteLoader={api:{market:{list:listMarket,install:installMarket},status:getStatus}};
            await (await import('/src/renderer/settings/renderer.js')).initView(document.querySelector('#market'));
        });
        await page.getByRole('tab',{name:'插件市场'}).click();
        const install = async name => {
            await page.getByRole('button',{name:'安装 '+name,exact:true}).click();
            await expect(page.getByRole('button',{name:'待生效 '+name})).toBeDisabled();
        };
        await install('歪比巴卜 · 文本编解码');
        assert.deepEqual(Object.keys(store.operations().pending), ['euphony-message-model','eencode-text']);
        store.cancel('eencode-text'); assert.deepEqual(store.operations().pending,{});
        await page.getByRole('button',{name:'刷新市场'}).click();
        await install('歪比巴卜 · 文本编解码');
        await install('Chronocat Media · WAV 转 SILK');
        assert.deepEqual(Object.keys(store.operations().pending),['euphony-message-model','eencode-text','chronocat-local-engines','chronocat-media-local']);
        assert.deepEqual(store.applyPending().errors,[]);
        const planned=store.plan('win32',false);
        const order=planned.order;
        for(const [sdk,plugin] of [['euphony-message-model','eencode-text'],['chronocat-local-engines','chronocat-media-local']]) {
            assert.ok(order.indexOf(sdk)>=0 && order.indexOf(sdk)<order.indexOf(plugin));
        }
        // Execute only the source bytes of the four local adaptations tested here.
        for(const [slug,p] of Object.entries(planned.plugins)){
            assert.equal(p.status,'ready');
            const compare = folder => {
                for(const d of fs.readdirSync(path.join(p.path.plugin,folder),{withFileTypes:true})){
                    const rel=path.join(folder,d.name);
                    if (d.isDirectory()) compare(rel);
                    else assert.deepEqual(fs.readFileSync(path.join(p.path.plugin,rel)),fs.readFileSync(path.join(root,'marketplace/adaptations',slug,rel)));
                }
            };compare('');
        }
        const getModule = (slug,file) => path.join(planned.plugins[slug].path.plugin,file);
        await page.evaluate(async()=>{
            LiteLoader.plugins = {'euphony-message-model':{path:{plugin:'/fixture/plugins/euphony-message-model'}}};
            await(await import('/modules/eencode-text/renderer.mjs')).onSettingWindowCreated(document.querySelector('#settings'));
        });
        const text=page.getByLabel('原文或 pge 密文'),key=page.getByLabel('原版 AES 文本密钥'),output=page.getByLabel('结果',{exact:true});
        const testKey='0123456789abcdef'.repeat(2), message='测试\n🙂';
        await key.fill(testKey); await text.fill(message); await page.getByRole('button',{name:'编码',exact:true}).click();
        await expect(output).toHaveValue(/^pge:/);
        const [iv, ciphertext]=(await output.inputValue()).slice(4).split('*');
        const dec=createDecipheriv('aes-256-ctr',testKey,iv);
        assert.equal(Buffer.concat([dec.update(Buffer.from(ciphertext,'hex')),dec.final()]).toString(),'pgd:'+message);
        const enc=createCipheriv('aes-256-ctr',testKey,iv);
        const oldBody=Buffer.concat([enc.update('pgd:旧消息'),enc.final()]).toString('hex');
        await text.fill('pge:'+Buffer.from(iv).toString('hex')+':'+oldBody); await page.getByRole('button',{name:'解码',exact:true}).click();
        await expect(output).toHaveValue('旧消息');
        await key.fill('short'); await page.getByRole('button',{name:'编码',exact:true}).click();
        await expect(output).toHaveValue('');
        await expect(page.getByRole('status').filter({hasText:'32 字节'})).toBeVisible();
        await page.evaluate(async text => {
            const bar = document.createElement('div'); bar.className = 'chat-func-bar'; bar.append(document.createElement('div'));
            const message = document.createElement('p'); message.textContent=text; document.body.append(bar,message);
            const selection = document.getSelection(), range = document.createRange();
            range.selectNodeContents(message); selection.removeAllRanges(); selection.addRange(range);
            const module = await import('/modules/eencode-text/renderer.mjs');
            module.onVueComponentMount(); module.onVueComponentMount();
        }, 'pge:'+iv+'*'+oldBody);
        const toolbarAction = page.getByRole('button',{name:'文本编解码',exact:true});
        await expect(toolbarAction).toHaveCount(1); await toolbarAction.click();
        const dialog = page.getByRole('dialog',{name:'歪比巴卜文本编解码'});
        await expect(dialog.getByLabel('原文或 pge 密文')).toHaveValue('pge:'+iv+'*'+oldBody);
        await dialog.getByLabel('原版 AES 文本密钥').fill(testKey);
        await dialog.getByRole('button',{name:'解码',exact:true}).click();
        await expect(dialog.getByLabel('结果',{exact:true})).toHaveValue('旧消息');
        await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0);
        let encode;
        global.LiteLoader={plugins:planned.plugins,api:{ipc:{handle:(slug,handlers)=>{
            assert.equal(slug,'chronocat-media-local'); encode=handlers.encode;
        }}}};
        require(getModule('chronocat-media-local','main.cjs'));
        const rate=24000,wav=Buffer.alloc(44+rate*2);
        wav.write('RIFF'); wav.writeUInt32LE(wav.length-8,4); wav.write('WAVEfmt ',8); wav.writeUInt32LE(16,16);
        wav.writeUInt16LE(1,20); wav.writeUInt16LE(1,22); wav.writeUInt32LE(rate,24); wav.writeUInt32LE(rate*2,28);
        wav.writeUInt16LE(2,32); wav.writeUInt16LE(16,34); wav.write('data',36); wav.writeUInt32LE(rate*2,40);
        for(let i=0;i<rate;i++)wav.writeInt16LE(Math.round(8000*Math.sin(440*i*2*Math.PI/rate)),44+i*2);
        await assert.rejects(encode(null,new Uint8Array(44)),/WAV/);
        const converted=await encode(null,wav);assert.equal(converted.duration,100);
        const codec=require(getModule('chronocat-media-local','codec/index.cjs'));
        assert.ok(codec.isSilk(converted.data));
        const decoded=await codec.decode(converted.data,rate);
        assert.ok(Math.abs(decoded.duration-1000)<=60 && decoded.data.some(b=>b));
        const host=require(getModule('chronocat-local-engines','index.cjs'));
        assert.ok(host.api.has('chronocat.internal.media.ntsilk.encode'));
        await assert.rejects(host.load({name:'incomplete',version:'1',apply({chronocat}) {
            chronocat.api.register('incomplete')('test.partial',async()=>true);
            throw Error('initialization failed');
        }}),/initialization failed/);
        assert.equal(host.api.has('test.partial'),false);
        await page.exposeFunction('runMedia', async bytes => {
            const result = await encode(null,Uint8Array.from(bytes));
            return {duration:result.duration,data:[...result.data]};
        });
        await page.evaluate(async()=>{
            window.betterLoaderLocalSilk={encode: async bytes => {
                const result=await window.runMedia([...bytes]);
                return {...result,data:Uint8Array.from(result.data)};
            }};
            await(await import('/modules/chronocat-media-local/renderer.mjs')).onSettingWindowCreated(document.querySelector('#settings'));
        });
        await page.getByLabel('选择 WAV 音频').setInputFiles({name:'tone.wav',mimeType:'audio/wav',buffer:wav});
        await page.getByRole('button',{name:'转换为 SILK'}).click();
        await expect(page.getByText('已转换 · 1.00 秒')).toBeVisible();
        const download = page.waitForEvent('download');
        await page.getByRole('button',{name:'保存 SILK'}).click();
        const saved = await download;
        assert.equal(saved.suggestedFilename(),'tone.silk');
        assert.deepEqual(fs.readFileSync(await saved.path()),Buffer.from(converted.data));
        assert.deepEqual(errors,[]);

    } finally {
        delete global.LiteLoader;
        if (browser) await browser.close();
        await new Promise(done=>server.close(done));
    }
});
