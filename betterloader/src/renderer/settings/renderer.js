import { resourceURL } from '../plugin-ui.js';
import template from './view.js';

const runtimeLabels = { ready: '可加载', disabled: '已禁用', blocked: '加载受阻', incompatible: '不兼容', error: '加载失败' };
const normalize = value => value.normalize('NFKC').trim().toLowerCase();

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

export async function initView(view) {
    const frame = el('template');
    frame.innerHTML = template;
    const sheet = el('link');
    sheet.rel = 'stylesheet';
    sheet.href = new URL('./style.css', import.meta.url).href;
    const root = view.attachShadow({ mode: 'open' });
    root.append(sheet, frame.content);

    const get = id => root.getElementById(id);
    const shapes = get('glyphs').content;
    const icon = name => shapes.querySelector(`[data-icon="${name}"]`).cloneNode(true);
    for (const node of root.querySelectorAll('[data-glyph]')) node.prepend(icon(node.dataset.glyph));

    const api = LiteLoader.api;
    const tabs = [...root.querySelectorAll('[role="tab"]')];
    const feedback = root.querySelector('.feedback');
    const globalSwitch = get('global-switch');
    const globalTrack = globalSwitch.querySelector('setting-switch');
    let section = 'installed', status;
    let busy = false, expandedSlug, feedbackTimer;
    let market, marketLoading = false, marketError = '';
    let marketCategory = '';
    const marketCategories = get('market-categories');

    function notice(text = '', error = false) {
        clearTimeout(feedbackTimer);
        feedback.hidden = !text;
        feedback.classList.toggle('error', error);
        feedback.replaceChildren();
        if (text) feedback.append(icon(error ? 'error' : 'healthy'), el('span', '', text));
        if (text && !error) feedbackTimer = setTimeout(() => notice(), 4500);
    }
    function syncButtons() {
        for (const node of root.querySelectorAll('[data-action]')) {
            node.disabled = busy || !status || node.hasAttribute('data-unavailable');
        }
    }
    function bind(node, key, work, success, reload = true) {
        node.dataset.action = key;
        node.onclick = async () => {
            if (busy || node.disabled) return;
            const origin = section;
            const focused = root.activeElement === node;
            busy = true;
            syncButtons();
            notice();
            try {
                const result = await work();
                if (result !== false && result !== null) {
                    if (reload) status = await api.status();
                    if (success && origin === section) notice(success);
                }
            } catch (error) {
                notice(error.message, true);
            } finally {
                busy = false;
                render();
                if (focused && origin === section && !root.activeElement) {
                    const next = root.querySelector(`[data-action="${CSS.escape(key)}"]`);
                    (next && !next.disabled ? next : get(section + '-tab')).focus({ preventScroll: true });
                }
            }
        };
        return node;
    }

    function command(label, key, work, success, kind = 'secondary') {
        const button = el('button', 'button ' + kind, label);
        button.type = 'button';
        return bind(button, key, work, success);
    }

    function installedPanel() {
        const panel = get('installed');
        const list = panel.querySelector('[data-list]');
        const query = normalize(panel.querySelector('input').value);
        const matches = item => normalize([item.name, item.description, item.slug].filter(Boolean).join(' ')).includes(query);
        const { pending, backups } = status.operations;
        const flags = status.config;
        globalSwitch.setAttribute('aria-checked', String(flags.enable_plugins));
        globalSwitch.querySelector('.switch-label').textContent = flags.enable_plugins ? '已开启' : '已关闭';
        globalTrack.toggleAttribute('is-active', flags.enable_plugins);
        globalSwitch.toggleAttribute('data-unavailable', status.safeMode);
        get('load-hint').textContent = status.safeMode ? '当前为安全模式，已暂停加载插件。' : '界面和预加载插件可重载，主进程变更需重启 QQ。';

        const rows = [];
        for (const plugin of Object.values(status.plugins)) {
            const { manifest, runtimeErrors = [] } = plugin;
            if (!matches(manifest)) continue;
            const { slug } = manifest;
            const operation = pending[slug];
            const disabled = !flags.enable_plugins || flags.disabled_plugins.includes(slug);
            const changing = disabled !== plugin.disabled && ['ready', 'disabled'].includes(plugin.status);
            const state = operation || changing ? '待生效' : runtimeLabels[plugin.status] || plugin.status;
            const row = el('article', 'plugin-row');
            const tile = el('span', 'plugin-icon');
            const thumb = manifest.thumb || manifest.icon;
            if (thumb) {
                const img = el('img');
                img.alt = ''; img.loading = 'lazy';
                img.onerror = () => tile.replaceChildren(icon('plugin'));
                img.src = resourceURL(`${plugin.path.plugin}/${thumb}`);
                tile.append(img);
            } else tile.append(icon('plugin'));
            const title = el('div', 'name-line');
            title.append(el('h3', '', manifest.name), el('span', 'version', 'v' + manifest.version));
            const copy = el('div', 'plugin-copy');
            copy.append(title, el('p', 'muted', manifest.description));
            if (state !== '可加载') copy.append(el('span', 'status-label', state));
            if (plugin.reason && plugin.reason !== state) copy.append(el('p', 'reason', plugin.reason));
            for (const error of runtimeErrors) copy.append(el('p', 'reason', '窗口加载失败：' + error));

            const toggle = el('button', 'switch-control');
            toggle.type = 'button'; toggle.setAttribute('role', 'switch');
            toggle.setAttribute('aria-label', '启用 ' + manifest.name);
            toggle.setAttribute('aria-checked', String(!disabled));
            toggle.toggleAttribute('data-unavailable', !flags.enable_plugins || status.safeMode);
            const track = el('setting-switch');
            track.setAttribute('aria-hidden', 'true'); track.toggleAttribute('is-active', !disabled); toggle.append(track);
            bind(toggle, 'enable-' + slug, () => api.plugin.setEnabled(slug, disabled), manifest.injects?.main ?
                '已保存。此插件使用主进程，正常重启 QQ 后生效。' : '已保存。可点击「重载插件」应用变更。');

            const more = el('button', 'icon-button');
            more.type = 'button'; more.title = '管理 ' + manifest.name;
            more.setAttribute('aria-label', more.title); more.append(icon('more'));
            const actions = el('div', 'row-actions');
            actions.id = 'actions-' + slug;
            more.setAttribute('aria-controls', actions.id);
            const expand = open => {
                expandedSlug = open ? slug : undefined;
                for (const other of list.querySelectorAll('[aria-expanded="true"]')) {
                    other.setAttribute('aria-expanded', 'false');
                    get(other.getAttribute('aria-controls')).hidden = true;
                }
                more.setAttribute('aria-expanded', String(open)); actions.hidden = !open;
            };
            more.setAttribute('aria-expanded', String(expandedSlug === slug));
            actions.hidden = expandedSlug !== slug;
            more.onclick = () => expand(actions.hidden);
            row.onkeydown = event => {
                if (event.key === 'Escape' && !actions.hidden) { expand(false); more.focus(); event.preventDefault(); }
            };
            if (operation) actions.append(command('取消待生效操作', 'cancel-' + slug, () => api.plugin.cancel(slug), '已取消待生效操作。'));
            if (backups[slug]) actions.append(command('回退上个版本', 'rollback-' + slug, () => api.plugin.rollback(slug), '已加入回退队列，可点击「重载插件」。'));
            actions.append(
                command('卸载并保留数据', 'remove-' + slug, () => api.plugin.delete(slug, [true, false]), '已加入卸载队列，插件数据将保留。'),
                command('卸载并删除数据…', 'purge-' + slug, () => api.plugin.delete(slug, [true, true]), '卸载及数据删除已安排，重启 QQ 生效。', 'danger')
            );
            row.append(tile, copy, toggle, more, actions);
            rows.push(row);
        }
        panel.querySelector('[data-count]').textContent = String(rows.length);
        list.className = rows.length ? 'surface list' : 'empty';
        list.replaceChildren(...(rows.length ? rows : [query ? '没有匹配的插件。' : '尚未安装插件。']));
    }

    async function loadMarket() {
        if (marketLoading || busy) return;
        marketLoading = true;
        marketError = '';
        render();
        try {
            market = await api.market.list();
            if (!market.categories.includes(marketCategory)) marketCategory = '';
            const focusedCategory = marketCategories.contains(root.activeElement) ? root.activeElement.value : undefined;
            marketCategories.replaceChildren(...['', ...market.categories].map(category => {
                const label = category || '全部';
                const button = el('button', '', label);
                button.type = 'button';
                button.value = category;
                button.setAttribute('aria-label', label);
                const count = el('span', 'category-count');
                count.setAttribute('aria-hidden', 'true');
                button.append(count);
                button.onclick = () => { marketCategory = category; render(); };
                return button;
            }));
            marketCategories.hidden = false;
            if (focusedCategory !== undefined) {
                ([...marketCategories.children].find(button => button.value === focusedCategory) || marketCategories.firstElementChild).focus({ preventScroll: true });
            }
            status = await api.status();
        }
        catch (error) { marketError = error.message; }
        finally { marketLoading = false; render(); }
    }

    function marketPanel() {
        const panel = get('market'), list = panel.querySelector('[data-list]');
        const message = get('market-message');
        message.textContent = marketLoading ? '正在读取插件市场…' : marketError || market?.warning || '';
        message.hidden = !message.textContent;
        get('market-refresh').disabled = marketLoading || busy;
        const query = normalize(panel.querySelector('input').value);
        const counts = new Map();
        const available = new Set(market?.plugins.filter(p => p.platform.includes(status.os.platform)).map(p => p.slug));
        let matches = 0;
        const rows = [];
        for (const item of market?.plugins || []) {
            if (!normalize([item.name, item.description, item.slug, item.category, ...item.authors].join(' ')).includes(query)) continue;
            matches++;
            counts.set(item.category, (counts.get(item.category) || 0) + 1);
            if (marketCategory && item.category !== marketCategory) continue;
            const row = el('article', 'market-row');
            const copy = el('div', 'plugin-copy'), title = el('div', 'name-line');
            title.append(el('h3', '', item.name), el('span', 'version', 'v' + item.version));
            copy.append(title, el('p', 'muted', item.description), el('p', 'entry-meta', [item.category, ...item.authors].join(' · ')));
            const pending = status.operations.pending[item.slug];
            const required = item.dependencies.filter(dep => status.operations.pending[dep]?.type !== 'install' &&
                (!status.plugins[dep] || status.operations.pending[dep]?.plugin));
            const missing = required.filter(dep => !available.has(dep) || status.operations.pending[dep]?.plugin);
            const unavailable = pending ? '待生效' : status.plugins[item.slug] ? '已安装' :
                !item.platform.includes(status.os.platform) ? '平台不适用' : missing.length ? '缺少依赖' : '';
            if (missing.length) copy.append(el('p', 'muted', '请先安装：' + missing.join('、')));
            else if (required.length && !unavailable) copy.append(el('p', 'muted', '一并安装依赖：' + required.join('、')));
            const button = el('button', 'button ' + (unavailable ? 'quiet' : 'secondary'), unavailable || '安装');
            button.type = 'button';
            button.setAttribute('aria-label', (unavailable || '安装') + ' ' + item.name);
            if (unavailable) button.dataset.unavailable = '';
            bind(button, 'market-' + item.slug, () => {
                button.textContent = '正在安装…';
                return api.market.install(item.slug, item.sha256);
            }, '已加入安装队列，可点击「重载插件」。');
            row.append(copy, button);
            rows.push(row);
        }
        for (const button of marketCategories.children) {
            button.setAttribute('aria-pressed', String(button.value === marketCategory));
            button.lastElementChild.textContent = String(button.value ? counts.get(button.value) || 0 : matches);
        }
        panel.querySelector('[data-count]').textContent = market ? String(rows.length) : '';
        list.className = rows.length ? 'surface list' : 'empty';
        list.replaceChildren(...rows);
        if (!rows.length && market) list.textContent = query ? '没有匹配的市场插件。' : marketCategory ? '该分类暂无插件。' : '还没有插件上架。';
    }

    function diagnosticsPanel() {
        const panel = get('diagnostics'), errors = [...status.diagnostics, ...status.operations.errors];
        const tone = errors.length ? 'error' : status.safeMode ? 'shield' : 'healthy';
        const summary = panel.querySelector('.health');
        summary.dataset.state = tone;
        summary.querySelector('.health-icon').replaceChildren(icon(tone));
        get('health-title').textContent = errors.length ? `${errors.length} 条诊断记录` : status.safeMode ? '安全模式运行中' : '暂无框架错误';
        const facts = [`已识别 ${Object.keys(status.plugins).length} 个插件`];
        if (status.metrics) facts.push(`初始化 ${Math.round(status.metrics.initializationMs)} ms`);
        get('health-detail').textContent = facts.join(' · ');

        const queued = Object.entries(status.operations.pending).filter(([slug]) => !Object.hasOwn(status.plugins, slug));
        get('pending-section').hidden = !queued.length;
        get('pending-list').replaceChildren(...queued.map(([slug, operation]) => {
            const row = el('article', 'pending-row');
            const copy = el('div', 'stretch');
            copy.append(el('h3', '', slug));
            if (operation.version) copy.append(el('span', 'muted', operation.version));
            row.append(copy, command('取消待生效操作', 'cancel-' + slug, () => api.plugin.cancel(slug), '已取消待生效操作。'));
            return row;
        }));

        get('log-section').hidden = !errors.length;
        get('log-list').replaceChildren(...errors.map(error => {
            const row = el('div', 'log-row'), line = el('div', 'name-line');
            line.append(el('strong', '', error.source || error.slug));
            if (error.time) line.append(el('time', 'entry-meta', new Date(error.time).toLocaleTimeString()));
            row.append(line, el('p', 'reason', error.message));
            return row;
        }));
        const versions = panel.querySelector('.versions');
        const fields = [['BetterLoader', status.versions.liteloader], ['QQNT', status.versions.qqnt], ['Electron', status.versions.electron], ['Node.js', status.versions.node]];
        versions.replaceChildren(...fields.map(([key,value]) => {
            const cell = el('div');
            cell.append(el('dt', '', key), el('dd', '', value));
            return cell;
        }));
        const path = panel.querySelector('.path');
        path.textContent = status.path.profile; path.title = status.path.profile;
        get('safe-state').textContent = status.safeMode ? '已开启' : '未开启';
    }

    function render() {
        for (const tab of tabs) {
            const id = tab.getAttribute('aria-controls'), selected = id === section;
            tab.tabIndex = selected ? 0 : -1;
            tab.setAttribute('aria-selected', String(selected));
            get(id).hidden = !status || !selected;
        }
        if (status) {
            get('reload-plugins').toggleAttribute('data-unavailable', status.safeMode);
            if (section === 'installed') installedPanel();
            else if (section === 'market') marketPanel();
            else diagnosticsPanel();
        }
        syncButtons();
    }

    function select(tab) {
        if (section !== tab.getAttribute('aria-controls')) notice();
        section = tab.getAttribute('aria-controls');
        render();
        if (section === 'market' && !market) void loadMarket();
    }
    for (const [index, tab] of tabs.entries()) {
        tab.onclick = () => select(tab);
        tab.onkeydown = event => {
            const next = { ArrowLeft: tabs[(index + tabs.length - 1) % tabs.length], ArrowRight: tabs[(index + 1) % tabs.length], Home: tabs[0], End: tabs.at(-1) }[event.key];
            if (next) { event.preventDefault(); select(next); next.focus(); }
        };
    }
    get('installed').querySelector('input').oninput = render;
    get('market').querySelector('input').oninput = render;
    get('market-refresh').onclick = loadMarket;
    bind(globalSwitch, 'global', () => api.plugin.setGlobalEnabled(!status.config.enable_plugins), '全局设置已保存，可点击「重载插件」。');
    bind(get('install'), 'install', () => api.plugin.chooseInstall(), '已加入安装队列，可点击「重载插件」，也可在「诊断与恢复」取消。');
    bind(get('reload-plugins'), 'reload-plugins', async () => {
        const result = await api.plugin.reload();
        if (result?.restartRequired) notice('请正常重启 QQ 以应用以下插件的变更：' + result.restartRequired.join('、'), true);
        return result;
    }, '', false);
    bind(get('open-profile'), 'profile', () => api.openPath(status.path.profile), '', false);
    bind(get('refresh'), 'refresh', async () => { status = await api.status(); }, '诊断已刷新。', false);

    async function start() {
        get('retry').hidden = true;
        get('loading').textContent = '正在读取插件状态…';
        try {
            status = await api.status();
            get('loading').hidden = true;
            render();
        } catch (error) {
            get('loading').textContent = '读取插件状态失败：' + error.message;
            get('retry').hidden = false;
        }
    }
    get('retry').onclick = start;
    await start();
}
