import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium, expect } from '@playwright/test';
import { createPreviewServer } from '../tools/preview.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const directory = path.resolve(process.env.BL_SITE_DIR || process.argv[2] || path.join(root, 'dist/site'));
const proof = path.join(root, 'dist/website-qa');
const { plugins: catalog, categories } = JSON.parse(fs.readFileSync(path.join(directory, 'catalog.json'), 'utf8'));
const record = catalog.find(item => item.maintained);
const { core } = JSON.parse(fs.readFileSync(path.join(directory, 'downloads/index.json'), 'utf8'));
const prefix = '/offline/betterloader/';
const server = createPreviewServer(directory, prefix);
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const homeURL = `http://127.0.0.1:${server.address().port}${prefix}`;
const errors = [];
const captures = [];
let browser;

async function pageFor(options = {}) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options });
    await context.route(/^https?:/, route => {
        if (route.request().url().startsWith(homeURL)) return route.continue();
        errors.push('External request: ' + route.request().url());
        return route.abort();
    });
    context.on('weberror', event => errors.push(event.error().message));
    context.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    context.on('response', response => { if (response.status() >= 400) errors.push(response.status() + ' ' + response.url().slice(0, 140)); });
    return context.newPage();
}

async function visit(page, file) {
    await page.goto(homeURL + file);
    await expect(page.getByRole('button', { name: '文档' })).toBeVisible();
    const measure = await page.evaluate(async () => {
        await document.fonts.ready;
        return {
            width: innerWidth, scroll: document.documentElement.scrollWidth,
            font: [...document.fonts].some(face => face.family === 'Geist' && face.status === 'loaded')
        };
    });
    assert.ok(measure.font, 'Geist did not load on ' + file);
    assert.ok(measure.scroll <= measure.width + 1, file + ' overflows: ' + JSON.stringify(measure));
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    const logo = page.getByRole('link', { name: 'BetterLoaderQQNT 首页' }).locator('img');
    const icon = page.locator('link[rel~="icon"]');
    await expect(icon).toHaveCount(1);
    assert.equal(await logo.evaluate(async img => { await img.decode(); return img.currentSrc; }), await icon.evaluate(link => link.href));

}

async function capture(page, name) {
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    const bytes = await page.screenshot({ path: path.join(proof, name + '.png') });
    assert.ok(bytes.length > 1000);
    captures.push(name);
}

async function checkPalette(page, mode) {
    const dark = mode === 'dark';
    await expect(page.locator('body')).toHaveCSS('background-color', dark ? 'rgb(16, 15, 15)' : 'rgb(255, 252, 240)');
    await expect(page.locator('body')).toHaveCSS('color', dark ? 'rgb(206, 205, 195)' : 'rgb(16, 15, 15)');
    const chrome = await page.evaluate(() => [...document.querySelectorAll('meta[name="theme-color"]')]
        .filter(tag => matchMedia(tag.media).matches).map(tag => tag.content.toUpperCase()));
    assert.deepEqual(chrome, [dark ? '#100F0F' : '#FFFCF0']);
}

async function checkCatalogPalette(page, mode) {
    await checkPalette(page, mode);
    const dark = mode === 'dark';
    const surface = page.locator('[data-slot="halo-input-shell"] > .relative');
    await expect(surface).toHaveCSS('background-image', 'none');
    await expect(surface).toHaveCSS('background-color', dark ? 'rgb(28, 27, 26)' : 'rgb(242, 240, 229)');
    await expect(page.locator('.plugin-card').first()).toHaveCSS('background-color', dark ? 'rgb(28, 27, 26)' : 'rgb(242, 240, 229)');
}

async function checkPaintedBackground(page, mode) {
    // Chromium can darken the painted pixel without changing getComputedStyle().
    const swatch = await page.screenshot({ clip: { x: 4, y: 84, width: 1, height: 1 }, scale: 'css' });
    const rgb = await page.evaluate(async bytes => {
        const image = await createImageBitmap(new Blob([Uint8Array.from(bytes)], { type: 'image/png' }));
        const context = new OffscreenCanvas(1, 1).getContext('2d');
        context.drawImage(image, 0, 0);
        image.close();
        return Array.from(context.getImageData(0, 0, 1, 1).data).slice(0, 3);
    }, Array.from(swatch));
    assert.deepEqual(rgb, mode === 'light' ? [255, 252, 240] : [16, 15, 15], 'Painted background on ' + page.url());
}

async function automaticDarkeningChecks() {
    const page = await pageFor({ colorScheme: 'dark', reducedMotion: 'reduce' });
    const session = await page.context().newCDPSession(page);
    await session.send('Emulation.setAutoDarkModeOverride', { enabled: true });
    await page.addInitScript({ path: fileURLToPath(import.meta.resolve('darkreader')) });
    await page.addInitScript(() => {
        document.addEventListener('readystatechange', () => {
            if (document.readyState === 'interactive') window.DarkReader.enable();
        });
    });
    await visit(page, 'plugins/index.html');
    const picker = page.getByRole('combobox', { name: '外观' });
    for (const [mode, label] of [['light', '浅色模式'], ['dark', '深色模式']]) {
        await picker.click();
        await page.getByRole('option', { name: label, exact: true }).click();
        for (let i = 0; i < 4; i++) {
            await page.reload();
            await expect(picker).toHaveText(label);
            assert.equal(await page.evaluate(() => window.DarkReader.isEnabled()), true);
            await checkCatalogPalette(page, mode);
            await checkPaintedBackground(page, mode);
        }
    }
    await visit(page, 'plugins/' + record.id + '.html');
    await page.evaluate(() => window.DarkReader.enable());
    await checkPalette(page, 'dark');
    await checkPaintedBackground(page, 'dark');
    await page.context().close();
}

async function appearanceChecks() {
    const page = await pageFor({ colorScheme: 'light', reducedMotion: 'reduce' });
    await visit(page, 'index.html');
    const picker = page.getByRole('combobox', { name: '外观', exact: true });
    async function select(label) {
        await picker.focus();
        await page.keyboard.press('Enter');
        await page.getByRole('option', { name: label, exact: true }).click();
        await expect(picker).toBeFocused();
    }
    await checkPalette(page, 'light');
    await expect(page.getByRole('link', {name:'下载 BetterLoader'})).toHaveCSS('background-color', 'rgb(16, 15, 15)');
    const preview = page.getByRole('img', { name: /插件管理界面/ });
    await expect(preview).toBeVisible();
    await expect(preview).toHaveCSS('background-image', /plugin-manager-light\.webp/);
    await capture(page, 'homepage-paper');
    await select('深色模式');
    await checkPalette(page, 'dark');
    await expect(page.getByRole('link', {name:'下载 BetterLoader'})).toHaveCSS('background-color', 'rgb(206, 205, 195)');
    await expect(preview).toHaveCSS('background-image', /plugin-manager-dark\.webp/);
    await capture(page, 'homepage-black');

    const other = await page.context().newPage();
    await other.goto(homeURL + 'docs/user.html');
    await checkPalette(other, 'dark');
    await select('浅色模式');
    await checkPalette(other, 'light');
    await other.close();

    await page.emulateMedia({ colorScheme: 'dark' });
    await checkPalette(page, 'light');
    await expect(preview).toHaveCSS('background-image', /plugin-manager-light\.webp/);
    await page.reload();
    await checkPalette(page, 'light');
    await select('跟随系统');
    await checkPalette(page, 'dark');
    await page.emulateMedia({ colorScheme: 'light' });
    await checkPalette(page, 'light');
    await visit(page, 'plugins/index.html');
    await checkCatalogPalette(page, 'light');
    await capture(page, 'catalog-paper');
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.setViewportSize({ width: 390, height: 844 });
    await checkCatalogPalette(page, 'dark');
    await capture(page, 'catalog-black-mobile');
    await picker.click();
    await expect(page.getByRole('listbox')).toBeVisible();
    const popup = page.locator('[data-slot="select-content"]');
    await expect(popup).toHaveCSS('background-color', 'rgb(28, 27, 26)');
    await page.keyboard.press('Escape');
    await expect(picker).toBeFocused();
    await page.context().close();

    // Delay the app indefinitely: a saved choice already applies before hydration.
    const firstPaint = await pageFor({ colorScheme: 'light' });
    await firstPaint.addInitScript(() => localStorage.setItem('betterloader-color', 'dark'));
    await firstPaint.route('**/assets/catalog.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
    await firstPaint.goto(homeURL);
    await checkPalette(firstPaint, 'dark');
    await expect(firstPaint.getByRole('link', { name:'文档', exact:true })).toBeVisible();
    await firstPaint.context().close();

    const restricted = await pageFor({colorScheme: 'light'});
    await restricted.addInitScript(() => {
        Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Unavailable', 'SecurityError'); } });
    });
    await visit(restricted, 'index.html');
    await restricted.getByRole('combobox', {name:'外观'}).click();
    await restricted.getByRole('option', {name:'深色模式'}).click();
    await checkPalette(restricted, 'dark');
    await restricted.context().close();
}

async function homeScrollChecks() {
    const page = await pageFor({ reducedMotion: 'no-preference', viewport: { width: 1280, height: 680 } });
    await page.addInitScript(() => {
        window.homeAnimations = [];
        window.cardArrivals = [];
        window.heroPaints = 0;
        const clear = CanvasRenderingContext2D.prototype.clearRect;
        CanvasRenderingContext2D.prototype.clearRect = function (...args) {
            if (this.canvas.closest('.home-scene')) window.heroPaints++;
            return clear.apply(this,args);
        };
        document.addEventListener('animationstart', event => {
            window.homeAnimations.push(event.animationName);
            if (event.animationName === 'plugin-arrive') window.cardArrivals.push(event.target.id);
        });
    });
    await visit(page, 'index.html');
    await expect.poll(() => page.evaluate(() => window.homeAnimations.includes('preview-enter'))).toBe(true);
    assert.ok(await page.evaluate(() => window.homeAnimations.includes('home-enter')));
    const panel = page.locator('#plugins');
    await expect(panel.getByRole('listitem')).toHaveCount(catalog.length);
    const hero = await page.locator('.home-scene').boundingBox();
    const paints = () => page.evaluate(() => window.heroPaints);
    const idleFrames = () => page.evaluate(async () => {
        const before = window.heroPaints;
        for (let i=0; i<16; i++) await new Promise(done => requestAnimationFrame(done));
        return window.heroPaints - before;
    });
    const pointerY = hero.y + hero.height / 2;
    await page.mouse.move(hero.x + hero.width / 2, pointerY);
    await expect.poll(idleFrames,{timeout:8000}).toBe(0);
    const settled = await paints();
    await page.mouse.move(hero.x + hero.width / 2 + 20, pointerY);
    await expect.poll(paints).toBeGreaterThan(settled);
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.mouse.move(hero.x + hero.width / 2 + 40, pointerY);
    await expect.poll(idleFrames).toBe(0);
    await page.emulateMedia({reducedMotion:'no-preference'});
    await expect.poll(idleFrames).toBe(0);
    const resumed = await paints();
    await page.mouse.move(hero.x + hero.width / 2 + 60, pointerY);
    await expect.poll(paints).toBeGreaterThan(resumed);
    const searchShell = panel.locator('[data-slot="halo-input-shell"]');
    assert.equal(await searchShell.evaluate(async shell => {
        let changes = 0;
        const observer = new MutationObserver(records => { changes += records.length; });
        observer.observe(shell,{attributes:true, attributeFilter:['style'],subtree:true});
        for (let i=0; i<16; i++) await new Promise(done => requestAnimationFrame(done));
        observer.disconnect();
        return changes;
    }),0,'Idle search must not animate inline layout styles');
    async function verifyScrollTransition(screen) {
        const track = screen.locator('.home-track');
        const intro = screen.locator('.home-intro');
        const visual = screen.locator('.home-visual');
        await expect(intro).toHaveCSS('position', 'sticky');
        const travel = await track.evaluate(el => el.offsetHeight - el.firstElementChild.offsetHeight);
        const sheet = screen.locator('.home-directory-sheet');
        const sheetTop = (await sheet.boundingBox()).y;
        const width = (await visual.boundingBox()).width;
        const scale = async () => (await visual.boundingBox()).width / width;
        const half = Math.round(travel * .5);
        await screen.mouse.wheel(0, half);
        await expect.poll(scale).toBeLessThan(.95);
        const halfwayScale = await scale();
        assert.ok(halfwayScale > .85);
        await expect(visual.getByRole('img')).toBeInViewport();
        assert.ok(Math.abs((await sheet.boundingBox()).y - (sheetTop - half)) < 2);
        await screen.mouse.wheel(0, half);
        await expect.poll(scale).toBeLessThan(halfwayScale - .05);
        const pinned = await intro.evaluate(el =>
            Math.abs(el.getBoundingClientRect().top - parseFloat(getComputedStyle(el).top)) < 2);
        assert.ok(pinned, 'The preview should stay in place as the catalog passes over it');
        await screen.mouse.wheel(0, -half);
        await expect.poll(async () => Math.abs(await scale() - halfwayScale)).toBeLessThan(.005);
        await screen.mouse.wheel(0, -half);
        await expect.poll(() => screen.evaluate(() => scrollY)).toBe(0);
        await expect.poll(scale).toBeCloseTo(1, 3);
    }
    await verifyScrollTransition(page);
    const later = panel.locator('.plugin-grid > li').nth(12);
    const delta = await later.evaluate(el => Math.round(el.getBoundingClientRect().top - innerHeight + el.offsetHeight * .36));
    await page.mouse.wheel(0, delta);
    const laterId = await later.locator('.plugin-card').getAttribute('id');
    await expect.poll(() => page.evaluate(id => window.cardArrivals.filter(item => item === id).length, laterId)).toBe(1);
    await expect(later.locator('.plugin-card')).toHaveCSS('opacity', '1');
    await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '插件目录' }).click();
    await expect(panel).toBeFocused();
    assert.equal(new URL(page.url()).hash, '#plugins');
    await panel.getByRole('button', { name: record.category, exact: true }).click();
    await panel.getByRole('searchbox').fill(record.slug);
    const card = panel.locator('#entry-' + record.id);
    await card.click();
    const back = page.getByRole('link', { name: '返回插件目录', exact: true });
    await expect(back).toHaveAttribute('href', /^\.\.\/index\.html\?.+#entry-/);
    await back.click();
    await expect(panel.getByRole('searchbox')).toHaveValue(record.slug);
    await expect(card).toBeFocused();
    await page.context().close();

    const mobile = await pageFor({ hasTouch: true, reducedMotion: 'no-preference', viewport: { width: 390, height: 844 } });
    await mobile.goto(pathToFileURL(path.join(directory, 'index.html')).href);
    await verifyScrollTransition(mobile);
    await mobile.mouse.wheel(0, 140);
    await expect.poll(() => mobile.evaluate(() => scrollY)).toBeGreaterThan(0);
    await mobile.emulateMedia({ reducedMotion: 'reduce' });
    await expect(mobile.locator('.home-intro')).toHaveCSS('position', 'static');
    await expect(mobile.locator('.home-visual')).toHaveCSS('transform', 'none');
    await expect(mobile.locator('.home-preview')).toHaveCSS('animation-name', 'none');
    await expect(mobile.locator('.home-scene canvas')).toBeHidden();
    await mobile.getByRole('link', { name: '浏览插件', exact: true }).tap();
    const local = mobile.locator('#plugins');
    await expect(local.getByRole('heading', { name: '插件目录' })).toBeInViewport();
    await local.getByRole('button', { name: record.category, exact: true }).tap();
    await local.getByRole('searchbox').fill(record.slug);
    await mobile.reload();
    await expect(local.getByRole('searchbox')).toHaveValue(record.slug);
    await expect(local.locator('#entry-' + record.id)).toBeInViewport();
    await local.locator('#entry-' + record.id).click();
    const localBack = mobile.getByRole('link', { name: '返回插件目录' });
    await expect(localBack).toHaveAttribute('href', /^\.\.\/index\.html\?.+#entry-/);
    await localBack.click();
    await expect(local.getByRole('searchbox')).toHaveValue(record.slug);
    await expect(local.locator('#entry-' + record.id)).toBeFocused();
    await mobile.context().close();
}

try {
    fs.mkdirSync(proof, { recursive: true });
    browser = await chromium.launch({ headless: true, channel: process.env.BROWSER_CHANNEL || (process.platform === 'win32' ? 'msedge' : 'chromium') });
    await homeScrollChecks();
    await automaticDarkeningChecks();
    await appearanceChecks();
    const page = await pageFor();
    await visit(page, 'index.html');
    const homeCards = page.locator('#plugins .plugin-card');
    const links = await homeCards.evaluateAll(list => list.map(a => a.pathname));
    assert.deepEqual(links.sort(), catalog.map(p => prefix + 'plugins/' + p.id + '.html').sort());
    assert.ok(!Object.keys(JSON.parse(fs.readFileSync(path.join(directory, '.betterloader-build.json')))).some(key => /penguin/i.test(key)));
    const hero = page.locator('.home-intro');
    const installGuide = hero.getByRole('link', { name: '安装指南', exact: true });
    await expect(hero.getByRole('heading', { level: 1 })).toHaveText(/BetterLoader/i);
    await expect(hero.getByRole('link')).toHaveCount(3);
    await expect(hero.getByRole('link', { name: '浏览插件' })).toHaveAttribute('href', '#plugins');
    await expect(installGuide).toHaveAttribute('href', 'docs/install.html');
    await capture(page, 'homepage-desktop');

    const download = page.waitForEvent('download');
    await page.getByRole('link', { name: '下载 BetterLoader' }).click();
    const zip = await download;
    assert.equal(zip.suggestedFilename(), core.filename);
    const hash = createHash('sha256');
    for await (const bytes of await zip.createReadStream()) hash.update(bytes);
    assert.equal(hash.digest('hex'), core.sha256);
    await installGuide.focus();
    await installGuide.press('Enter');
    await expect(page).toHaveURL(homeURL + 'docs/install.html');
    const guideArticle = page.locator('article');
    await expect(guideArticle).toContainText('Install.cmd');
    await expect(guideArticle).toContainText('sh ./Install.sh');
    await expect(guideArticle).toContainText('Install.command');
    await expect(guideArticle).toContainText('--qwqnt-plugins');
    await capture(page, 'installation-desktop');
    await page.goto(homeURL + 'index.html#install');
    await expect(page).toHaveURL(homeURL + 'docs/install.html');

    const trigger = page.getByRole('button', { name: '文档' });
    await trigger.focus(); await page.keyboard.press('ArrowDown');
    const firstBook = page.getByRole('menuitem', { name: '安装指南' });
    await expect(firstBook).toBeVisible();
    await expect(firstBook).toBeFocused();
    await page.keyboard.press('Escape'); await expect(trigger).toBeFocused();
    await trigger.hover();
    await expect(firstBook).toBeVisible();
    await capture(page, 'document-menu');
    await firstBook.click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('安装指南');
    await page.getByRole('navigation', { name: '手册列表' }).getByRole('link', { name: '使用指南' }).click();
    await expect(page.getByRole('heading', { name: '管理已安装的插件' })).toBeVisible();
    await page.getByRole('navigation', { name: '本页目录' }).getByRole('link').first().click();
    assert.ok(new URL(page.url()).hash);
    await capture(page, 'handbook-desktop');

    await visit(page, 'plugins/index.html');
    await capture(page, 'catalog-desktop');
    const search = page.getByRole('searchbox', { name: '搜索插件' });
    const cards = page.getByRole('list', { name: '插件列表' }).getByRole('listitem');
    const categoryNav = page.getByRole('group', { name: '插件分类' });
    const category = categoryNav.getByRole('button', { name: record.category, exact: true });
    const total = categoryNav.getByRole('button', { name: '全部', exact: true });
    await expect(cards).toHaveCount(catalog.length);
    await expect(total).toHaveAttribute('aria-pressed', 'true');
    const directoryPanel = page.locator('#plugins');
    await expect(directoryPanel.getByRole('combobox')).toHaveCount(1);
    await expect(directoryPanel.getByText(/^(可直接安装|待适配|分功能版可安装|需自行打包|查看上游|缺少清单|清单不兼容)$/)).toHaveCount(0);
    const pickedCard = page.locator('#entry-' + record.id);
    await expect(pickedCard.locator('.plugin-summary')).toHaveText(record.summary);
    await expect(pickedCard.locator('.plugin-category')).toHaveText(record.category);
    await search.fill(record.summary);
    await expect(pickedCard).toBeVisible();
    await search.fill('');
    await category.focus();
    await category.press('Space');
    await expect(category).toBeFocused();
    await expect(category).toHaveAttribute('aria-pressed', 'true');
    await expect(total).toHaveAttribute('aria-pressed', 'false');
    await expect(cards).toHaveCount(catalog.filter(item => item.categoryId === record.categoryId).length);
    assert.equal(new URL(page.url()).searchParams.get('category'), record.categoryId);
    await search.fill(record.slug);
    const platform = page.getByRole('combobox', { name: '平台', exact: true });
    await platform.click();
    await page.getByRole('option', { name: 'Windows', exact: true }).click();
    await expect(platform).toBeFocused();
    const matches = catalog.filter(p => p.slug === record.slug && p.categoryId === record.categoryId && p.platforms.includes('win32')).length;
    await expect(cards).toHaveCount(matches);
    assert.equal(new URL(page.url()).searchParams.get('os'), 'win32');
    await page.reload();
    await expect(search).toHaveValue(record.slug);
    await expect(category).toHaveAttribute('aria-pressed', 'true');
    await expect(platform).toContainText('Windows');
    await expect(cards).toHaveCount(matches);
    const detailLink = pickedCard;
    const detailURL = new URL(await detailLink.getAttribute('href'), page.url());
    assert.equal(detailURL.pathname, prefix + 'plugins/' + encodeURIComponent(record.id) + '.html');
    await detailLink.focus();
    await detailLink.press('Enter');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(record.name);
    await expect(page.locator('article')).toContainText(record.summary);
    const communityVersion = catalog.find(item => !item.maintained && item.repo === record.repo);
    await expect(page.getByRole('link', { name: '社区版 ' + communityVersion.version })).toBeVisible();
    await capture(page, 'plugin-desktop');
    await page.getByRole('link', { name: '返回插件目录', exact: true }).click();
    await expect(search).toHaveValue(record.slug);
    await expect(platform).toContainText('Windows');
    await expect(category).toHaveAttribute('aria-pressed', 'true');
    await search.fill('no-plugin-matches-6029');
    await expect(page.getByText('没有匹配的插件。', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: '清除筛选' }).click();
    await expect(search).toBeFocused();
    await expect(cards).toHaveCount(catalog.length);
    await expect(total).toHaveAttribute('aria-pressed', 'true');
    assert.equal(new URL(page.url()).search, '');
    await page.goto(homeURL + 'plugins/index.html?scope=recipe&state=unavailable&os=linux');
    await expect(platform).toContainText('Linux');
    await expect(cards).toHaveCount(catalog.filter(p => p.platforms.includes('linux')).length);
    assert.equal(new URL(page.url()).search, '?os=linux');
    await platform.focus(); await page.keyboard.press('Enter');
    await expect(page.getByRole('listbox')).toBeVisible();
    await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
    await expect(platform).toBeFocused();
    await page.goto(homeURL + 'compare.html#plugin=' + encodeURIComponent(record.slug));
    await expect(search).toHaveValue(record.slug);
    await expect(platform).toContainText('全部平台');
    assert.equal(new URL(page.url()).searchParams.has('scope'), false);

    for (const width of [320, 390, 768, 1440]) {
        const mobile = width < 640;
        const screen = await pageFor({ viewport: { width, height: mobile ? 844 : 900 }, hasTouch: mobile, reducedMotion: 'reduce' });
        for (const [name, file] of [['homepage','index.html'], ['catalog','plugins/index.html'], ['plugin','plugins/' + record.id + '.html'], ['handbook','docs/developer.html']]) {
            await visit(screen, file);
            if (width === 390) await capture(screen, name + '-mobile');
            if (mobile) {
                const header = await screen.locator('header nav').evaluate(nav =>
                    [...nav.querySelectorAll('button, a')].filter(el => el.getBoundingClientRect().width).map(el => {
                        const r = el.getBoundingClientRect();
                        return r.left >= 0 && r.right <= innerWidth && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
                    }));
                assert.ok(header.every(Boolean), 'Header controls overlap at ' + width);
            }
            if (name === 'homepage') {
                const clickable = await screen.getByRole('link', { name: '下载 BetterLoader' }).evaluate(link => {
                    const r = link.getBoundingClientRect();
                    return r.bottom <= innerHeight && link.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
                });
                assert.ok(clickable, 'Download obscured at ' + width);
                if (mobile) {
                    const [mobileDownload] = await Promise.all([
                        screen.waitForEvent('download'),
                        screen.getByRole('link', { name: '下载 BetterLoader' }).tap()
                    ]);
                    assert.equal(mobileDownload.suggestedFilename(), core.filename);
                    await screen.getByRole('main').getByRole('link', { name: '安装指南' }).tap();
                    await expect(screen.getByRole('heading', { level: 1 })).toHaveText('安装指南');
                }
            }
            if (name === 'catalog' && mobile) {
                const nav = screen.getByRole('group', { name: '插件分类' });
                const mobileCategory = nav.getByRole('button', { name: record.category, exact: true });
                await mobileCategory.tap();
                await expect(mobileCategory).toHaveAttribute('aria-pressed', 'true');
                await screen.getByRole('combobox', {name:'平台',exact:true}).tap();
                await screen.getByRole('option', {name:'Windows', exact:true}).tap();
                const filtered = screen.getByRole('list', { name: '插件列表' }).getByRole('listitem');
                await expect(filtered).toHaveCount(catalog.filter(p => p.platforms.includes('win32') && p.categoryId === record.categoryId).length);
                const summary = screen.locator('#entry-' + record.id + ' .plugin-summary');
                await expect(summary).toHaveText(record.summary);
                await summary.scrollIntoViewIfNeeded();
                const bounds = await summary.boundingBox();
                await screen.touchscreen.tap(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
                await expect(screen.getByRole('heading', { level: 1 })).toHaveText(record.name);
            }
            if (name === 'plugin' && mobile) {
                await expect(screen.getByRole('link', { name: /下载 ZIP/ })).toBeInViewport();
            }
        }
        if (mobile) {
            await screen.getByRole('button', { name: '文档' }).tap();
            const menu = screen.getByRole('menu');
            await expect(menu).toBeVisible();
            const r = await menu.boundingBox();
            assert.ok(r.x >= 0 && r.x + r.width <= width + 1);
            await screen.getByRole('menuitem', { name: '使用指南' }).tap();
            await expect(screen.getByRole('heading', {level:1})).toHaveText('使用指南');
        }
        await screen.context().close();
    }

    const offline = await pageFor({ javaScriptEnabled: false, colorScheme: 'dark' });
    await offline.goto(pathToFileURL(path.join(directory,'compare.html')).href + '#install');
    await expect(offline.getByRole('list', { name: '插件列表' }).getByRole('listitem')).toHaveCount(catalog.length);
    await checkPalette(offline, 'dark');
    await expect(offline.locator(':target')).toBeInViewport();
    await expect(offline.getByRole('link', { name: '下载 BetterLoader' })).toBeVisible();
    await offline.getByRole('main').getByRole('link', { name: '安装指南', exact: true }).click();
    await expect(offline.getByRole('heading', { level: 1 })).toHaveText('安装指南');
    await offline.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '插件目录', exact: true }).click();
    const offlineCatalog = offline.getByRole('list', { name: '插件列表' });
    await expect(offlineCatalog.getByRole('listitem')).toHaveCount(catalog.length);
    for (const { label } of categories) await expect(offlineCatalog.locator('.plugin-category').filter({ hasText: label }).first()).toBeVisible();
    await expect(offlineCatalog.locator('.plugin-summary').filter({ hasText: record.summary }).first()).toBeVisible();
    await offlineCatalog.getByRole('link', { name: record.name, exact: true }).first().click();
    await expect(offline.getByRole('heading', { level: 1 })).toHaveText(record.name);
    await offline.getByRole('link', { name: '文档', exact: true }).click();
    await expect(offline.getByRole('heading', { level: 1 })).toHaveText('使用指南');
    const local = await pageFor();
    await local.goto(pathToFileURL(path.join(directory, 'plugins/index.html')).href + '?scope=local');
    const fileCategory = local.getByRole('group', { name: '插件分类' }).getByRole('button', { name: record.category, exact: true });
    await expect(local.getByRole('list', { name: '插件列表' }).getByRole('listitem')).toHaveCount(catalog.length);
    await fileCategory.click();
    await local.getByRole('searchbox').fill(record.slug);
    await local.reload();
    await expect(fileCategory).toHaveAttribute('aria-pressed', 'true');
    await local.locator('#entry-' + record.id).click();
    const returnToFiltered = local.getByRole('link', { name: '返回插件目录', exact: true });
    const returnQuery = new URLSearchParams({ q: record.slug, category: record.categoryId });
    await expect(returnToFiltered).toHaveAttribute('href', 'index.html?' + returnQuery + '#entry-' + record.id);
    await returnToFiltered.click();
    await expect(local.getByRole('searchbox')).toHaveValue(record.slug);
    await local.getByRole('button', { name: '清除筛选' }).click();
    await local.reload();
    await expect(local.getByRole('combobox', { name: '平台', exact: true })).toContainText('全部平台');
    await expect(local.getByRole('list', { name: '插件列表' }).getByRole('listitem')).toHaveCount(catalog.length);
    assert.deepEqual(errors, []);
    console.log('Layro 官网验收通过：Paper/Black 配色、系统跟随与跨页记忆、框架下载、系统要求和安装指南、菜单、组合筛选、URL、触屏、减少动态、离线和无脚本入口。截图 ' + captures.length + ' 张。');
} finally {
    if (browser) await browser.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
}
