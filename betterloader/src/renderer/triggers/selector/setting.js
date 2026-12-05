import { Runtime } from '../../runtime.js';
import { resourceURL } from '../../plugin-ui.js';

export function mountSettings() {
    const tab = document.querySelector('.setting-tab');
    const template = tab?.querySelector('.nav-item');
    const content = document.querySelector('.setting-main .setting-main__content');
    const nativeView = content?.querySelector('.q-scroll-view');
    const title = document.querySelector('.setting-main .setting-title');
    if (!template || !content || !nativeView || !title) return;

    const nav = document.createElement('div');
    nav.className = 'nav-bar liteloader';
    const panel = document.createElement('div');
    panel.className = 'q-scroll-view scroll-view--show-scrollbar liteloader';
    panel.style.display = 'none';
    tab.append(nav);
    content.append(panel);
    const originalDisplay = nativeView.style.display;
    const pending = new Set();

    function select(event) {
        const item = event.target.closest('.nav-item');
        if (!item || !tab.contains(item)) return;
        const ours = item.parentElement === nav;
        nativeView.style.display = ours ? 'none' : originalDisplay;
        panel.style.display = ours ? 'block' : 'none';
        const label = item.querySelector('.name')?.textContent;
        if (label) (title.childNodes[1] || title).textContent = label;
        for (const other of tab.querySelectorAll('.nav-item-active')) other.classList.remove('nav-item-active');
        item.classList.add('nav-item-active');
    }
    // A trusted pointer click can run microtasks between target and bubbling listeners.
    tab.addEventListener('click', select, true);

    function add(plugin, mount) {
        const { slug, name, thumb } = plugin.manifest;
        const item = template.cloneNode(true);
        item.classList.remove('nav-item-active');
        item.dataset.slug = slug;
        const image = document.createElement('img');
        image.alt = ''; image.width = image.height = 20;
        image.src = slug === 'config_view' ? 'local://root/src/common/static/layers.svg' :
            thumb ? resourceURL(plugin.path.plugin + '/' + thumb) : 'local://root/src/common/static/default.svg';
        // Legacy settings pages replace the sidebar icon after mounting.
        const originalIcon = item.querySelector('.q-icon, .q-svg-icon');
        const icon = originalIcon instanceof HTMLElement ? originalIcon : document.createElement('i');
        if (icon !== originalIcon) {
            if (originalIcon) originalIcon.replaceWith(icon);
            else item.prepend(icon);
        }
        icon.classList.add('q-icon', 'q-svg-icon', 'icon');
        icon.replaceChildren(image);
        const label = item.querySelector('.name');
        if (label) label.textContent = name;
        const view = document.createElement('div');
        view.classList.add('tab-view', slug);
        const feedback = document.createElement('div');
        feedback.setAttribute('role', 'status');
        let started = false;
        item.addEventListener('click', () => {
            if (view.parentElement !== panel) panel.replaceChildren(feedback, view);
            if (started) return;
            started = true;
            feedback.textContent = '正在打开' + name + '…';
            const observer = new MutationObserver(check);
            const timer = setTimeout(() => {
                if (!check()) showRetry('插件尚未显示设置内容。');
            }, 3500);
            function stop() {
                clearTimeout(timer); observer.disconnect(); pending.delete(stop);
            }
            function check() {
                const root = view.shadowRoot || view;
                const content = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, node => {
                    if (node.nodeType === Node.TEXT_NODE) return node.textContent.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
                    if (node.matches('style,link,script,template,[hidden]')) return NodeFilter.FILTER_REJECT;
                    return node.matches('input,textarea,button,select,img,svg,canvas,iframe,video,audio') || node.shadowRoot ?
                        NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
                });
                if (!content.nextNode()) {
                    if (view.shadowRoot) observer.observe(view.shadowRoot, { subtree:true, childList:true, characterData:true });
                    return false;
                }
                stop(); feedback.hidden = true; return true;
            }
            function showRetry(message) {
                const retry = document.createElement('button');
                retry.type = 'button'; retry.textContent = '重新载入设置窗口';
                retry.onclick = () => location.reload();
                feedback.hidden = false;
                feedback.replaceChildren(message + ' ', retry);
            }
            observer.observe(view, { subtree:true, childList:true, characterData:true });
            pending.add(stop);
            Promise.resolve().then(() => {
                if (view.isConnected) return mount(view);
                stop(); started = false;
            }).then(check, error => {
                stop();
                const message = String(error?.message || error);
                showRetry('设置页加载失败：' + message);
                if (slug !== 'config_view') LiteLoader.api.diagnostics.report(slug, 'renderer', message).catch(console.error);
            });
        });
        nav.append(item);
    }
    add({ manifest:{slug:'config_view',name:'BetterLoaderQQNT'} }, async view => {
        const { initView } = await import('../../settings/renderer.js');
        await initView(view);
    });
    const stopObserving = Runtime.observeHooks('onSettingWindowCreated', add);
    return {
        connected: () => nav.isConnected && panel.isConnected && nativeView.isConnected && title.isConnected,
        dispose() {
            stopObserving(); tab.removeEventListener('click', select, true);
            for (const stop of pending) stop();
            nativeView.style.display = originalDisplay;
            nav.remove(); panel.remove();
        }
    };
}
