const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium, expect } = require('@playwright/test');

test('compact message groups follow virtual-list order, sender identity and chat boundaries', async t => {
    const browser = await chromium.launch({ channel:process.env.BROWSER_CHANNEL || (process.platform === 'win32' ? 'msedge' : 'chromium') });
    t.after(() => browser.close());
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const origin = 'https://chat.test.invalid';
    await page.route('**/*', route => {
        const { origin:host, pathname } = new URL(route.request().url());
        if (host !== origin) return route.abort();
        if (pathname === '/') return route.fulfill({ contentType:'text/html', body:`<!doctype html>
        <script type="importmap">{"imports":{"local://root/src/renderer/plugin-ui.js":"/src/renderer/plugin-ui.js"}}</script><style>
            .viewport-item { padding-block:5px } .ml-item { margin-block:3px; padding-block:3px }
            .message { padding-block:6px } .message-container { display:flex; padding-block:4px }
            .avatar-span { width:32px; height:32px } .user-name { height:15px }
            .msg-content-container { display:inline-block; padding:4px 10px; border-radius:16px; background:#ddd }
        </style><div id="app"><div class="ml-list" id="list" role="log"></div></div>` });
        const files = ['toolbox-message-groups.mjs','toolbox-list-mount.mjs','toolbox-group-avatar.mjs','toolbox-message-time.mjs','toolbox-appearance.mjs','toolbox-unread.mjs'];
        const file = pathname.startsWith('/src/common/chat-style/') || files.includes(pathname.slice(1)) ?
            'src/common/chat-style/' + path.posix.basename(pathname) : pathname.slice(1);
        if (!files.some(name => file === 'src/common/chat-style/' + name) &&
            !['src/renderer/plugin-ui.js','plugins/telegram_chat/renderer.js'].includes(file)) return route.abort();
        return route.fulfill({contentType:'text/javascript', path:path.join(__dirname,'..',file)});
    });
    await page.goto(origin);
    await page.evaluate(async () => {
        const { watchMessageGroups } = await import('/toolbox-message-groups.mjs');
        window.addRow = (key, mode='id') => {
            const wrapper = document.createElement('div');
            wrapper.className = 'viewport-item';
            const row = document.createElement('div');
            row.className = 'ml-item';
            row.innerHTML = '<div class="message"><div class="message-container"><i class="avatar-span"></i><div class="message-content__wrapper"><div class="user-name">同名</div><div class="msg-content-container"><span class="message-content">样本</span></div></div></div></div>';
            const message = row.firstElementChild;
            if (mode === 'id') row.dataset.senderUid = key;
            if (mode === 'component') message.__VUE__ = [{props:{msgRecord:{senderUid:key}}}];
            if (mode === 'self') row.querySelector('.msg-content-container').classList.add('container--self');
            if (mode === 'avatar') {
                const img = document.createElement('img');
                img.setAttribute('src', 'https://q2.qlogo.cn/headimg_dl?dst_uin=' + key + '&spec=100');
                row.querySelector('.avatar-span').append(img);
            }
            wrapper.append(row); list.append(wrapper);
            return row;
        };
        addRow('A'); addRow('A'); addRow('A'); addRow('B');
        const divider = document.createElement('div'); divider.setAttribute('role','separator'); list.append(divider);
        addRow('B'); addRow('C','component'); addRow('C','component');
        addRow('self','self'); addRow('self','self'); addRow('','unknown'); addRow('','unknown');
        addRow('1234567','avatar'); addRow('1234567','avatar');
        window.groups = () => [...list.querySelectorAll('.ml-item')].map(el => el.dataset.ltGroup || '-').join(',');
        window.stop = watchMessageGroups(()=>{});
    });
    await expect.poll(() => page.evaluate('groups()')).toBe('first,middle,last,-,-,first,last,first,last,-,-,first,last');
    const metrics = await page.evaluate(() => {
        const rows = [...list.querySelectorAll('.ml-item')];
        const bubble = i => rows[i].querySelector('.msg-content-container');
        return {
            avatars: rows.slice(0,3).map(r => getComputedStyle(r.querySelector('.avatar-span')).visibility),
            names: rows.slice(0,3).map(r => getComputedStyle(r.querySelector('.user-name')).display),
            gaps: [1,2].map(i => bubble(i).getBoundingClientRect().top - bubble(i-1).getBoundingClientRect().bottom),
            incoming: [getComputedStyle(bubble(1)).borderTopLeftRadius,getComputedStyle(bubble(1)).borderBottomLeftRadius,getComputedStyle(bubble(1)).borderTopRightRadius],
            outgoing:[getComputedStyle(bubble(7)).borderBottomRightRadius,getComputedStyle(bubble(8)).borderTopRightRadius],
            texts: rows.map(r=>r.querySelector('.message-content').textContent)
        };
    });
    assert.deepEqual(metrics.avatars,['hidden','hidden','visible']);
    assert.deepEqual(metrics.names,['block','none','none']);
    assert.ok(metrics.gaps.every(gap => gap >= 0 && gap <= 3),'gaps between consecutive bubbles: ' + metrics.gaps);
    assert.deepEqual(metrics.incoming, ['4px','4px','16px']);
    assert.deepEqual(metrics.outgoing,['4px','4px']);
    assert.ok(metrics.texts.every(s=>s==='样本'));
    await page.evaluate(() => { list.children[1].firstChild.dataset.senderUid = 'D'; });
    await expect.poll(() => page.evaluate('groups().split(",").slice(0,3).join(",")')).toBe('-,-,-');
    await page.evaluate(() => window.stop());
    await expect(page.locator('[data-lt-group]')).toHaveCount(0);
    assert.equal(await page.locator('.msg-content-container').first().evaluate(e=>getComputedStyle(e).borderBottomLeftRadius),'16px');
    assert.equal(await page.locator('.avatar-span').first().evaluate(e=>getComputedStyle(e).visibility),'visible');
    await t.test('a recalled bubble keeps its own label clear of the next compact message', async () => {
        await page.evaluate(async () => {
            list.replaceChildren();
            const style=document.createElement('style'); style.id='anti-recall-css';
            style.textContent=`
                .message-content__wrapper { display:flex; min-height:38px }
                .message-content-recalled-parent { position:relative; overflow:visible; margin-bottom:15px }
                .with-shadow .message-content-recalled-parent { margin-bottom:25px; box-shadow:0 0 8px 5px red!important }
                .message-content-recalled { position:absolute; top:calc(100% + 6px); left:0; padding:4px 8px;
                    margin-bottom:2px; font-size:12px; white-space:nowrap; color:red; pointer-events:none }
            `;
            document.head.append(style);
            window.setRecall = (i,selector,tip) => {
                const host=list.querySelectorAll('.ml-item')[i].querySelector(selector);
                host.classList.add('message-content-recalled-parent');
                host.querySelector(':scope > .message-content-recalled')?.remove();
                if (tip) {
                    const label=document.createElement('div');
                    label.className='message-content-recalled'; label.textContent='已撤回'; host.append(label);
                }
            };
            // The last row belongs to another sender. Its ordinary spacing is also a boundary.
            for (const id of ['A','A','A','B']) {
                const row=addRow(id);
                const label=row.querySelector('.user-name');
                row.querySelector('.message-container').before(label);
            }
            list.classList.add('with-shadow');
            setRecall(0,'.message-content__wrapper',true);
            const { watchMessageGroups }=await import('/toolbox-message-groups.mjs');
            window.stop=watchMessageGroups(()=>{},true);
        });
        await expect.poll(()=>page.evaluate('groups()')).toBe('first,middle,last,-');
        const clearance = i => page.evaluate(index => {
            const rows=list.querySelectorAll('.ml-item'), tag=rows[index].querySelector('.message-content-recalled');
            return rows[index+1].querySelector('.msg-content-container').getBoundingClientRect().top - tag.getBoundingClientRect().bottom;
        },i);
        assert.ok(await clearance(0) >= 2,'the first label overlaps the following message');
        // The plugin can mark a bubble later, either on its wrapper or on the bubble itself.
        await page.evaluate(() => { setRecall(1,'.msg-content-container',true); setRecall(2,'.message-content__wrapper',true); });
        assert.ok(await clearance(1) >= 2,'the middle label overlaps the following message');
        assert.ok(await clearance(2) >= 2,'the last label overlaps the following group');
        assert.notEqual(await page.locator('.message-content-recalled-parent').first().evaluate(el=>getComputedStyle(el).boxShadow),'none');
        await page.evaluate(() => { list.classList.remove('with-shadow'); document.documentElement.style.fontSize='24px'; });
        assert.ok(await clearance(1) >= 2,'a label without a shadow still needs space');
        const y = () => page.locator('.ml-item').nth(2).evaluate(el=>el.getBoundingClientRect().top);
        const labelled = await y();
        await page.evaluate(() => setRecall(1,'.msg-content-container',false));
        assert.ok(await y() < labelled,'turning the label off restores compact spacing');
        await expect.poll(()=>page.evaluate('groups()')).toBe('first,middle,last,-');
        await page.evaluate(() => {
            stop(); document.documentElement.style.removeProperty('font-size');
            list.classList.remove('with-shadow'); document.getElementById('anti-recall-css').remove();
        });
    });

    await t.test('video and text share a sender run, including when the video mounts after its row', async () => {
        await page.evaluate(async () => {
            list.replaceChildren();
            const {watchMessageGroups} = await import('/toolbox-message-groups.mjs');
            const addVideo = (uid,source) => {
                const row=addRow('', 'unknown');
                const player=document.createElement('div'); player.className='video-element';
                player.style.cssText='width:120px;border-radius:16px';
                player.innerHTML='<video muted playsinline width="120" height="150"></video><span role="separator"></span><button type="button">播放</button>';
                row.querySelector('.msg-content-container').replaceWith(player);
                const model={senderUid:uid,senderUin:uid==='u_a'?'1234567':'7654321'};
                if(source==='row') row.firstChild.__VUE__=[{props:{msgRecord:model}}];
                if(source==='player') player.__VUE__=[{provides:{msgRecord:{value:model}}}];
                const button=player.querySelector('button'), video=player.querySelector('video');
                const canvas=document.createElement('canvas');
                canvas.width=24;canvas.height=30;
                const ctx=canvas.getContext('2d');ctx.fillRect(0,0,24,30);
                video.muted=true;video.srcObject=canvas.captureStream(5);
                button.onclick=async () => {
                    if(video.paused) { ctx.fillRect(0,0,10,10); await video.play(); button.textContent='暂停'; }
                    else { video.pause(); button.textContent='播放'; }
                };
                return row;
            };
            addVideo('u_a','row');
            addRow('u_a','component');
            addVideo('u_a','player');
            addRow('1234567','avatar');
            addVideo('u_b','player');
            addVideo('u_b','player');
            window.stop=watchMessageGroups(()=>{});
        });
        await expect.poll(()=>page.evaluate('groups()')).toBe('first,middle,middle,last,first,last');
        const player=page.locator('.video-element').first();
        await expect(player).toHaveAttribute('data-lt-bubble','');
        assert.equal(await player.evaluate(el=>getComputedStyle(el).borderBottomLeftRadius),'4px');
        const bounds=await player.locator('video').boundingBox();
        await player.getByRole('button',{name:'播放'}).click();
        await expect(player.getByRole('button',{name:'暂停'})).toBeVisible();
        assert.ok(await player.locator('video').evaluate(v=>!v.paused && v.srcObject.active));
        await player.getByRole('button',{name:'暂停'}).click();
        assert.ok(await player.locator('video').evaluate(v=>v.paused));
        // Replace the delayed media surface and reuse its row for a different sender.
        await page.evaluate(() => {
            const current=list.querySelectorAll('.video-element')[1], replacement=current.cloneNode(true);
            replacement.__VUE__=[{provides:{msgRecord:{value:{senderUid:'u_b',senderUin:'7654321'}}}}];
            current.replaceWith(replacement);
        });
        await expect.poll(()=>page.evaluate('groups()')).toBe('first,last,-,-,first,last');
        // A real timeline divider still breaks two videos from the same sender.
        await page.evaluate(() => {
            const time=document.createElement('div'); time.className='date-divider';
            list.lastElementChild.before(time);
        });
        await expect.poll(()=>page.evaluate('groups()')).toBe('first,last,-,-,-,-');
        await page.evaluate(() => { stop(); for(const v of list.querySelectorAll('video')) v.srcObject?.getTracks().forEach(t=>t.stop()); });
        await expect(page.locator('[data-lt-group],[data-lt-bubble]')).toHaveCount(0);
        const restored=await player.locator('video').boundingBox();
        assert.equal(restored.width,bounds.width);
        assert.equal(restored.height,bounds.height);
    });
    await page.evaluate(async () => {
        const { watchMessageGroups, bindRenderedSender } = await import('/toolbox-message-groups.mjs');
        document.getElementById('list').remove();
        window.stop = watchMessageGroups(()=>{});
        window.mountLate = () => {
            const list = document.createElement('div'); list.className='ml-list'; list.id='list';
            document.getElementById('app').append(list);
            const a=addRow('', 'unknown'), b=addRow('', 'unknown');
            a.id='m1'; b.id='m2';
            bindRenderedSender(a.querySelector('.message'), 'm1', 'u_test', false);
            bindRenderedSender(b.querySelector('.message'), 'm2', 'u_test', false);
        };
    });
    // The conversation may mount long after opening a window or after keyboard navigation.
    await page.waitForTimeout(1600);
    await page.evaluate('mountLate()');
    await expect.poll(() => page.evaluate('groups()')).toBe('first,last');
    await page.evaluate(() => { list.children[1].firstChild.id='m3'; });
    await expect.poll(() => page.evaluate('groups()')).toBe('-,-');
    await page.evaluate('stop()');
    await page.evaluate(async () => {
        document.getElementById('list').remove();
        app.innerHTML = '<div id="scrollport" style="height:156px;width:300px;overflow-y:auto;border:2px solid"><div class="ml-list" id="list"></div></div>';
        for (const uid of [...Array(20).fill('A'),...Array(12).fill('B')]) {
            const row=addRow(uid);
            row.parentElement.style.cssText='overflow:hidden;contain:layout paint';
            row.querySelector('.avatar-span').addEventListener('click', () => { window.clicked = uid; });
        }
        const {watchMessageGroups} = await import('/toolbox-message-groups.mjs');
        window.stop=watchMessageGroups(()=>{},true);
        window.setScroll = y => { scrollport.scrollTop = y; scrollport.dispatchEvent(new Event('scroll')); };
        window.pinState = () => {
            const avatar=list.querySelector('[data-lt-floating]');
            if (!avatar) return null;
            const rect=avatar.getBoundingClientRect(), frame=scrollport.getBoundingClientRect();
            const center=document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2);
            const sender=avatar.closest('.ml-item').dataset.senderUid;
            const visible=[...list.querySelectorAll('.ml-item')].filter(row => {
                if (row.dataset.senderUid!==sender) return false;
                const a=row.querySelector('.avatar-span'), r=a.getBoundingClientRect();
                return getComputedStyle(a).visibility === 'visible' && r.height>0 && r.bottom>frame.top && r.top<frame.bottom;
            }).length;
            return { sender, visible, height:rect.height, bottom:Math.round(frame.top+scrollport.clientTop+scrollport.clientHeight-rect.bottom),
                hit:center===avatar, layout:scrollport.scrollHeight, x:rect.x+rect.width/2, y:rect.y+rect.height/2 };
        };
    });
    const pin = () => page.evaluate('pinState()');
    // Start near the tail, then move upwards by several rows without changing QQ's layout.
    await page.evaluate('setScroll(300)');
    await expect.poll(async () => (await pin())?.bottom).toBe(6);
    const baselineHeight=(await pin()).layout;
    for (const y of [250,180,90,30,110,190]) {
        await page.evaluate(y=>setScroll(y),y);
        await expect.poll(async () => {
            const state=await pin();
            return state && [state.sender,state.visible,state.height,state.bottom,state.hit,state.layout];
        }).toEqual(['A',1,32,6,true,baselineHeight]);
    }
    const target=await pin();
    await page.mouse.click(target.x,target.y);
    assert.equal(await page.evaluate('window.clicked'),'A');
    await page.evaluate(async () => {
        const holder=list.querySelector('[data-lt-floating]').closest('.viewport-item');
        holder.replaceWith(holder.cloneNode(true));
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    });
    await expect.poll(async () => { const s=await pin(); return s && [s.hit,s.visible,s.bottom]; }).toEqual([true,1,6]);
    await page.evaluate(() => setScroll(scrollport.scrollTop + list.children[20].getBoundingClientRect().top - scrollport.getBoundingClientRect().top));
    await expect.poll(async () => (await pin())?.sender).toBe('B');
    await page.evaluate(() => setScroll(scrollport.scrollHeight));
    await expect.poll(pin).toBe(null);
    await page.evaluate('stop()');
    await expect(page.locator('[data-lt-floating],[data-lt-muted-avatar],[data-lt-avatar-layer],[data-lt-shell],[data-lt-group]')).toHaveCount(0);
    await t.test('the standalone renderer owns grouping and exposes separate settings', async () => {
        await page.evaluate(async () => {
            window.LiteLoader = {
                plugins:{telegram_chat:{status:'ready'}},
                api:{config:{
                    get:async (slug, defaults) => { if(slug !== 'telegram_chat') throw new Error(slug); return defaults; },
                    set:async (slug, value) => { if(slug !== 'telegram_chat') throw new Error(slug); window.saved=value; return true; }
                }}
            };
            list.replaceChildren(); addRow('a'); addRow('a');
            const view = document.createElement('div'); document.body.append(view);
            const plugin = await import('/plugins/telegram_chat/renderer.js');
            await plugin.onSettingWindowCreated(view);
            location.hash='#/main/message';
            const { installAppearance } = await import('/src/common/chat-style/toolbox-appearance.mjs');
            installAppearance(async () => ({message:{mergeMessage:true,mergeMessageKeepTime:true}}), () => {});
        });
        await expect(page.locator('[data-lt-group]')).toHaveCount(2);
        await expect(page.locator('html')).not.toHaveAttribute('data-lt-keep-time','');
        const enabled = page.getByRole('checkbox',{name:'连续消息合并'});
        await expect(enabled).toBeChecked();
        await enabled.uncheck();
        await page.getByRole('button',{name:'保存设置'}).click();
        await expect(page.locator('[data-lt-group]')).toHaveCount(0);
        assert.deepEqual(await page.evaluate(() => window.saved),{groups:false,floating:true,keepTime:false});
    });
    assert.deepEqual(errors,[]);
    await t.test('show message time updates mounted rows without making group separators visible', async () => {
        await page.goto(origin+'/?fixture=message-time#/main/message');
        const stamp = new Date(2026,11,7,15,24,36).getTime();
        await page.evaluate(async stamp => {
            const original = document.querySelector('#list');
            for (const id of ['first','second']) {
                const item = document.createElement('article');
                item.id=id; item.className='ml-item'; item.dataset.senderUid='same';
                item.innerHTML='<div class="message"><div class="message__timestamp">QQ separator</div><div class="message-container"><div class="user-name">测试</div><div class="message-content__wrapper"><div class="msg-content-container">测试消息</div></div></div></div>';
                original.append(item);
            }
            const { installAppearance } = await import('/src/common/chat-style/toolbox-appearance.mjs');
            const { noteMessageTime } = await import('/src/common/chat-style/toolbox-message-time.mjs');
            document.querySelector('#first .message').__VUE__=[{props:{msgRecord:{msgTime:String(stamp/1000)}}}];
            noteMessageTime(document.querySelector('#second .message'),stamp + 1000);
            const message={mergeMessage:true,mergeMessageKeepTime:false,showMsgTime:false,showMsgTimeFormat:'220',showMsgTimeDateFormat:'000'};
            installAppearance(async () => ({message}), apply => {
                window.changeTime = patch => { Object.assign(message,patch); apply({message}); };
            });
        },stamp);
        const times = page.locator('time[data-bl-toolbox-time]');
        await expect(page.locator('#second')).toHaveAttribute('data-lt-group','last');
        await expect(times).toHaveCount(0);
        await page.evaluate(() => changeTime({showMsgTime:true}));
        await expect(times).toHaveText(['15:24','15:24']);
        await expect(times.first()).toBeVisible();
        await expect(times.nth(1)).toBeVisible();
        await expect(page.locator('#second .message__timestamp')).toBeHidden();
        await page.evaluate(() => changeTime({showMsgTimeFormat:'222',showMsgTimeToSenderName:true}));
        await expect(times).toHaveText(['15:24:36','15:24:37']);
        await expect(page.locator('#first .user-name time')).toBeVisible();
        await expect(page.locator('#second .message-content__wrapper time')).toBeVisible();
        await page.evaluate(() => changeTime({showMsgElapsedTime:true}));
        await expect(times.first()).toHaveText(/前|刚刚/);
        await page.evaluate(() => { document.querySelector('#second').id='recycled'; });
        await expect(page.locator('#recycled time')).toHaveCount(0);
        await page.evaluate(() => changeTime({showMsgTime:false}));
        await expect(times).toHaveCount(0);
        assert.deepEqual(errors,[]);
    });
});
