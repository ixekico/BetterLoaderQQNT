import * as ui from 'local://root/src/renderer/plugin-ui.js';

let button;
let scheduled = false;
let busy = false;
let revision = 0;
let pinned;
let problem = '';

function paint() {
    for (const el of document.querySelectorAll('[data-bl-pin]')) {
        el.disabled = busy;
        if (pinned !== undefined) el.setAttribute('aria-pressed', String(pinned));
        el.textContent = pinned ? '取消置顶' : '置顶';
        el.title = problem || '切换当前窗口置顶';
    }
}

async function refresh() {
    if (busy) return;
    const ticket = ++revision;
    try {
        const state = await betterPin.get();
        if (ticket === revision) { pinned = state; problem = ''; }
    } catch (error) {
        if (ticket === revision) problem = error.message;
    }
    paint();
}

function control(view) {
    const el = document.createElement('button');
    el.type = 'button';
    el.dataset.blPin = '';
    el.setAttribute('aria-label', '当前窗口置顶');
    el.style.cssText = 'app-region:no-drag;color:inherit;background:transparent;padding:0 .65em';
    el.textContent = '置顶';
    el.onclick = async () => {
        if (busy) return;
        busy = true; ++revision; paint();
        try {
            pinned = await betterPin.toggle();
            problem = '';
            if (view) ui.notice(view, pinned ? '当前窗口已置顶。' : '已取消置顶。');
        } catch (error) {
            problem = error.message;
            if (view) ui.notice(view, problem, true);
        } finally { busy = false; paint(); }
    };
    return el;
}

export function onVueComponentMount() {
    if (button?.isConnected || scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
        scheduled = false;
        const bar = ui.windowControls ? ui.windowControls() : document.querySelector('.window-control-area');
        if (!bar) return;
        button = control();
        bar.prepend(button);
        void refresh();
    });
}
onVueComponentMount();
window.addEventListener('focus', refresh);
window.addEventListener('pagehide', () => window.removeEventListener('focus', refresh), { once: true });

export function onSettingWindowCreated(view) {
    const title = document.createElement('h2');
    title.textContent = '窗口置顶';
    view.replaceChildren(title, control(view));
    return refresh();
}
