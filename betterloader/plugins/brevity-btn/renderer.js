import * as ui from 'local://root/src/renderer/plugin-ui.js';

const slug = 'brevity-btn';
const defaults = { hideLogo: true, hideVip: true, compactSidebar: false };
let button;
let scheduled = false;

function apply({ hideLogo, hideVip, compactSidebar }) {
    ui.style('bl-brevity', [
        hideLogo && '.sidebar-nav .qq-logo {display:none!important}',
        hideVip && '.sidebar-nav :is([data-role="vip"],.vip-entry) {display:none!important}',
        compactSidebar && '.sidebar-nav .nav-item {margin-block:2px!important}',
        // Replacing the title bar must never strand a user without navigation.
        'body:has(#bl-brevity-toggle[aria-expanded="false"]) .container .sidebar {display:none!important}',
        '#bl-brevity-toggle {app-region:no-drag;background:transparent;color:inherit;border:0;padding:0 .65em}'
    ].filter(Boolean).join('\n'));
}

export function onVueComponentMount() {
    if (button?.isConnected || scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
        scheduled = false;
        const bar = ui.windowControls ? ui.windowControls() : document.querySelector('.window-control-area');
        const sidebar = document.querySelector('.container .sidebar');
        if (!bar || !sidebar || sidebar.contains(bar)) return;
        button = document.createElement('button');
        button.type = 'button';
        button.id = 'bl-brevity-toggle';
        button.textContent = '侧栏';
        button.title = '展开或收起侧栏';
        button.setAttribute('aria-label', button.title);
        button.setAttribute('aria-expanded', 'true');
        button.onclick = () => button.setAttribute('aria-expanded', String(button.getAttribute('aria-expanded') === 'false'));
        bar.prepend(button);
    });
}

apply(await LiteLoader.api.config.get(slug, defaults));
onVueComponentMount();

export function onSettingWindowCreated(view) {
    return ui.settings(view, slug, 'QQ 纯享模式', defaults, [
        { key: 'hideLogo', label: '隐藏侧栏 QQ 标志', type: 'checkbox' },
        { key: 'hideVip', label: '隐藏会员入口', type: 'checkbox' },
        { key: 'compactSidebar', label: '缩小侧栏间距', type: 'checkbox' }
    ], apply);
}
