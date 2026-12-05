const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { unzipSync } = require('fflate');
const { chromium, expect } = require('@playwright/test');

test('chat bubble adaptation imports legacy styles and saves through the profile API', async () => {
    const root = path.resolve(__dirname, '../marketplace');
    const source = fs.readFileSync(path.join(root, 'adaptations/custom_msgbub/renderer.js'));
    const archive = unzipSync(fs.readFileSync(path.join(root, 'plugins/custom_msgbub/plugin.zip')));
    assert.deepEqual(Buffer.from(archive['renderer.js']),source);
    const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || (process.platform === 'win32' ? 'msedge' : 'chromium') });
    try {
        const page = await browser.newPage();
        await page.route('https://bubble.invalid/**', route => {
            const name = new URL(route.request().url()).pathname;
            if (name === '/renderer.js') return route.fulfill({ contentType:'text/javascript',body:source });
            if (name === '/') return route.fulfill({ contentType:'text/html;charset=utf-8',
                body:'<main></main><div class="msg-content-container container--self">消息</div>' });
            return route.abort();
        });
        await page.goto('https://bubble.invalid/');
        await page.evaluate(async () => {
            window.LiteLoader = { api:{ config:{
                get: async (_slug,defaults) => window.saved || defaults,
                set: async (_slug,value) => { window.saved = value; return true; }
            } } };
            const { onSettingWindowCreated } = await import('/renderer.js');
            await onSettingWindowCreated(document.querySelector('main'));
        });
        const bubble = page.locator('.msg-content-container');
        await expect(bubble).toHaveCSS('border-radius','16px');
        await page.getByLabel('导入旧版气泡配置').setInputFiles({name:'previous.json', mimeType:'application/json',
            buffer:Buffer.from(JSON.stringify({enableCMM:true, sharedBubbleStyle:'border-radius: 8px;', selfBubbleStyle:'color: red;', othersBubbleStyle:''}))});
        await expect(page.getByRole('status')).toContainText('已读入');
        await page.getByRole('button',{name:'保存样式'}).click();
        await expect(bubble).toHaveCSS('border-radius','8px');
        await expect(bubble).toHaveCSS('color','rgb(255, 0, 0)');
        await page.getByLabel('启用气泡样式').uncheck();
        await page.getByRole('button',{name:'保存样式'}).click();
        await expect(bubble).toHaveCSS('border-radius','0px');
    } finally { await browser.close(); }
});
