import { settings } from 'local://root/src/renderer/plugin-ui.js';

const slug = 'LiteLoaderQQNT-Esc-Shortcut-Key';
const defaults = { hideWindow: false };
let config = await LiteLoader.api.config.get(slug, defaults);

function keydown(event) {
    if (event.key !== 'Escape' || event.defaultPrevented || event.repeat || event.isComposing ||
        event.altKey || event.ctrlKey || event.shiftKey || event.metaKey) return;
    // Inspect the composed path: a focused editor can sit inside a shadow root.
    if (event.composedPath().some(el => el instanceof HTMLElement && (el.isContentEditable ||
        el.matches('input,textarea,select,[role="textbox"],[role="combobox"]')))) return;
    const visible = el => !el.closest('[hidden],[inert],[aria-hidden="true"]') && el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible';
    // Native dialogs and open menus own their Escape behavior.
    if (Array.from(document.querySelectorAll('dialog[open],[role="menu"],[role="listbox"]')).some(visible)) return;
    const dialog = Array.from(document.querySelectorAll('[role="dialog"],.q-dialog')).filter(visible).at(-1);
    if (dialog) {
        const close = Array.from(dialog.querySelectorAll('button[aria-label="关闭"],[role="button"][aria-label="关闭"],.close-btn')).find(el =>
            !el.matches(':disabled,[aria-disabled="true"]') && visible(el));
        if (close) { event.preventDefault(); close.click(); }
        return;
    }
    if (location.hash === '#/main/message') {
        const back = Array.from(document.querySelectorAll('.chat-header button[aria-label="返回"],.chat-header [role="button"][aria-label="返回"]')).find(visible);
        if (back && !back.matches(':disabled,[aria-disabled="true"]')) { event.preventDefault(); back.click(); return; }
    }
    if (config.hideWindow) { event.preventDefault(); void betterEscape.hide().catch(error => console.warn('[ESC]', error.message)); }
}

window.addEventListener('keydown', keydown);
window.addEventListener('pagehide', () => window.removeEventListener('keydown', keydown), { once: true });
export function onSettingWindowCreated(view) {
    return settings(view, slug, 'ESC 快捷键', defaults, [
        { key: 'hideWindow', label: '没有弹窗或返回按钮时，Esc 隐藏当前窗口', type: 'checkbox' }
    ], value => { config = value; });
}
