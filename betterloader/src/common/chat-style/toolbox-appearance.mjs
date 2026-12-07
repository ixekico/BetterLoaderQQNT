// The channel carries invalidations and a list of confirmed visual effects, never chat content.
import { watchUnread } from './toolbox-unread.mjs';
import { watchMessageGroups } from './toolbox-message-groups.mjs';
import { watchMessageTimes } from './toolbox-message-time.mjs';
import { watchList } from './toolbox-list-mount.mjs';
const list = ':is(.recent-contact, .recent-contact-list, .two-col-layout__aside)';
const sender = ':is(.user-name, .message-name, .message-sender, .message-container .msg-content-container > .message-header)';
const avatar = ':is(.ml-list, .chat-msg-area) .avatar-span';
const rules = {
    avatars: [list + ' :is(.recent-contact-item .item__title, .recent-contact-item .summary-main, .list-item__title, .list-item__summary .summary-main)', 'display:none'],
    badges: [':is(.sidebar, .sidebar-nav, .sidebar__nav) :is(.q-badge-num, .q-badge-sub, .q-badge__red, .q-badge__dot)', 'display:none'],
    names: [':is(.recent-contact-item, .contact-buddy-item, .chat-header__contact-name, .user-name) :is(.vip-name, [style*="--vip"]), .chat-header__contact-name.vip-name, .user-name.vip-name',
        'color:var(--text_primary,inherit);-webkit-text-fill-color:currentColor;background-image:none;text-shadow:none;filter:none'],
    levels: [sender + ' :is(.q-tag--grey, .q-tag:has(.level))', 'display:none'],
    titles: [sender + ' .q-tag--purple', 'display:none'],
    tags: [sender + ' .q-tag', 'display:none'],
    sticky: [avatar, 'position:sticky;align-self:flex-start;top:10px;bottom:10px'],
    bottom: [avatar, 'position:static;align-self:flex-end'],
    stickers: ['.sticker-bar', 'display:none'],
    gifs: [':is(.menu-stickers, .menu-stickers-panel, .face-panel) :is(button, [role="tab"], .q-icon):is([title="GIF热图"], [aria-label="GIF热图"]), :is(.menu-stickers, .menu-stickers-panel) :is(button, [role="tab"]):has(.q-icon[title="GIF热图"])', 'display:none']
};
const keys = { avatars:'message.onlyAvatar', badges:'message.disabledBadge', names:'message.removeVipName',
    levels:'disableQtag.level', titles:'disableQtag.title', tags:'disableQtag.all', stickers:'message.disabledSticker', gifs:'message.disabledHotGIF',
    back:'message.goBackMainList', drag:'message.disabledSlideMultipleSelection', unread:'message.removeBubbleLimit',
    split:'message.unlockMainMinSize', merge:'message.mergeMessage', esc:'preventEscape' };
const channelName = 'lite_tools:shared-appearance';

export function visualFlags({ message = {}, disableQtag = {} }) {
    return { avatars:!!message.onlyAvatar, badges:!!message.disabledBadge, names:!!message.removeVipName,
        levels:!!disableQtag.level, titles:!!disableQtag.title, tags:!!disableQtag.all,
        sticky:!!message.avatarSticky?.enabled && !message.avatarSticky.toBottom,
        bottom:!!message.avatarSticky?.enabled && !!message.avatarSticky.toBottom,
        stickers:!!message.disabledSticker, gifs:!!message.disabledHotGIF };
}

export function installAppearance(read, onOptions) {
    const standalone = globalThis.LiteLoader?.plugins?.telegram_chat?.status === 'ready';
    const root = document.documentElement;
    const css = Object.entries(rules).map(([name, [selectors, declarations]]) =>
        'html[data-lt-' + name + '] :is(' + selectors + '){' +
        declarations.split(';').map(value => value + '!important').join(';') + '}'
    ).join('\n') + `
        @media(max-width:700px) {
            html[data-lt-split] .two-col-layout:has(>.two-col-layout__aside):has(>.two-col-layout__main:not(:empty)) {
                display:grid!important; grid-template-columns:clamp(64px,28%,180px) minmax(0,1fr)!important;
            }
            html[data-lt-split] .two-col-layout:has(>.two-col-layout__main:not(:empty)) > :is(.two-col-layout__aside,.two-col-layout__main) {
                display:flex!important; position:relative!important; inset:auto!important; min-width:0!important;
                width:auto!important; max-width:none!important; visibility:visible!important; transform:none!important;
            }
        }`;
    let sheet, inChat = false, generation = 0, channel, input, start, stopUnread, stopGroups, escapeGuard;
    let routeKey, stopDiscovery, groupsFloat, messageTimes, ended = false;
    const narrow = matchMedia('(max-width:700px)');
    let back = false, drag = false;
    const confirmed = new Set();
    function confirm(name) {
        if (!confirmed.has(name)) {
            confirmed.add(name);
            channel?.postMessage({ matches:[name] });
        }
    }
    function report(probe = false) {
        if (!channel) return;
        if (narrow.matches && root.hasAttribute('data-lt-split')) {
            const pane = document.querySelector('.two-col-layout > .two-col-layout__main:not(:empty)');
            const aside = pane?.parentElement.querySelector(':scope > .two-col-layout__aside');
            if (aside && pane.clientWidth && aside.clientWidth && pane.getBoundingClientRect().left >= aside.getBoundingClientRect().right - 1) confirm('split');
        }
        for (const [name, [selectors]] of Object.entries(rules)) {
            if (!root.hasAttribute('data-lt-' + name)) continue;
            const target = document.querySelector(selectors);
            if (!target) continue;
            const style = getComputedStyle(target);
            let applied = style.display === 'none';
            if (name === 'names') applied = style.backgroundImage === 'none' && style.webkitTextFillColor === style.color;
            if (name === 'sticky') applied = style.position === 'sticky';
            if (name === 'bottom') applied = style.alignSelf === 'flex-end';
            if (applied) confirm(name);
        }
        if (probe && confirmed.size) channel.postMessage({ matches:[...confirmed] });
    }
    function press(event) {
        start = undefined;
        if (!drag || event.button !== 0 || event.pointerType !== 'mouse' || !(event.target instanceof Element)) return;
        const area = event.target.closest('.chat-msg-area,.ml-area,.ml-root,[role="log"]');
        if (!area || event.target.closest('.message-content__wrapper,.message-content,.msg-content-container,.v-scrollbar-track,[role="scrollbar"],button,a,input,textarea,[contenteditable="true"]')) return;
        start = { x:event.clientX, y:event.clientY, area };
    }
    function move(event) {
        if (!start || !drag || !(event.buttons & 1) || !(event.target instanceof Node) || !start.area.contains(event.target)) return;
        if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < 4) return;
        if (event.cancelable) event.preventDefault();
        event.stopImmediatePropagation();
        confirm('drag');
    }
    function release() { start = undefined; }
    function mouseBack(event) {
        if (!back || event.button !== 3 || event.defaultPrevented || !location.hash.startsWith('#/main/message')) return;
        const labels = ':is([title="返回消息列表"],[aria-label="返回消息列表"],[aria-label="返回会话列表"],[aria-label="返回"])';
        const candidates = document.querySelectorAll('.chat-header :is(button,[role="button"])' + labels);
        const button = [...candidates].find(el => !el.matches(':disabled,[aria-disabled="true"]') && el.getClientRects().length && getComputedStyle(el).visibility === 'visible');
        if (!button) return;
        event.preventDefault(); event.stopPropagation(); button.click();
        requestAnimationFrame(() => { if (!button.isConnected || !button.getClientRects().length) confirm('back'); });
    }
    function guardEscape(event) {
        if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229 || event.defaultPrevented ||
            event.altKey || event.ctrlKey || event.shiftKey || event.metaKey || document.fullscreenElement) return;
        if (event.target instanceof Element && event.target.closest('select,input[type="search"],[aria-expanded="true"]')) return;
        const overlays = document.querySelectorAll('dialog[open],[role="dialog"],[role="menu"],[role="listbox"],.q-context-menu,.q-dialog,:popover-open');
        if ([...overlays].some(el => el.getClientRects().length && getComputedStyle(el).visibility === 'visible')) return;
        event.preventDefault(); event.stopImmediatePropagation();
        confirm('esc');
    }
    function apply(options) {
        if (!routeKey) return;
        if (options.preventEscape && !escapeGuard) {
            escapeGuard = new AbortController();
            for (const event of ['keydown','keyup']) window.addEventListener(event,guardEscape,{capture:true,signal:escapeGuard.signal});
        } else if (!options.preventEscape && escapeGuard) {
            escapeGuard.abort(); escapeGuard = undefined;
        }
        if (!inChat) return;
        if (options.message?.showMsgTime) {
            if (messageTimes) messageTimes.update(options.message);
            else messageTimes = watchMessageTimes(options.message);
        } else if (messageTimes) {
            messageTimes.stop(); messageTimes = undefined;
        }
        const flags = visualFlags(options);
        const merge = !standalone && !!options.message?.mergeMessage;
        if (!standalone) root.toggleAttribute('data-lt-keep-time', !!options.message?.mergeMessageKeepTime);
        const floating = !!options.message?.avatarSticky?.enabled;
        if (stopGroups && (!merge || floating !== groupsFloat)) { stopGroups(); stopGroups = undefined; }
        if (merge && !stopGroups) {
            groupsFloat = floating;
            stopGroups = watchMessageGroups(confirm, floating);
        }
        flags.split = !!options.message?.unlockMainMinSize && routeKey === 'main/message';
        if (options.message?.removeBubbleLimit && location.hash.startsWith('#/main/message')) {
            if (!stopUnread) stopUnread = watchUnread(confirm);
        } else if (stopUnread) { stopUnread(); stopUnread = undefined; }
        back = !!options.message?.goBackMainList;
        drag = !!options.message?.disabledSlideMultipleSelection;
        if (!drag) release();
        if (!input && (back || drag)) {
            input = new AbortController();
            const capture = { capture:true, signal:input.signal };
            window.addEventListener('pointerdown', press, capture);
            window.addEventListener('pointermove', move, capture);
            window.addEventListener('mousemove', move, capture);
            for (const event of ['pointerup','pointercancel','blur']) window.addEventListener(event, release, capture);
            window.addEventListener('mouseup', mouseBack, capture);
        } else if (input && !back && !drag) {
            input.abort(); input = undefined;
        }
        for (const [name, enabled] of Object.entries(flags)) root.toggleAttribute('data-lt-' + name, enabled);
        if (!sheet && Object.values(flags).some(Boolean)) {
            sheet = document.createElement('style');
            sheet.textContent = css;
            document.head.append(sheet);
        }
        report();
    }
    async function refresh() {
        const current = ++generation;
        const options = await read();
        if (current === generation) apply(options);
    }
    function leave() {
        generation++;
        input?.abort(); input = undefined; release();
        stopUnread?.(); stopUnread = undefined;
        stopGroups?.(); stopGroups = undefined;
        messageTimes?.stop(); messageTimes = undefined;
        escapeGuard?.abort(); escapeGuard = undefined;
        if (!standalone) root.removeAttribute('data-lt-keep-time');
        channel?.close(); channel = undefined;
        sheet?.remove(); sheet = undefined;
        for (const name of Object.keys(rules)) root.removeAttribute('data-lt-' + name);
        root.removeAttribute('data-lt-split');
    }
    function route() {
        if (ended) return;
        let next = /^#\/(main\/message|chat|setting|image-viewer|forward)(?:[/?]|$)/.exec(location.hash)?.[1];
        const localConversation = !next && ['app:', 'file:'].includes(location.protocol) && !/login/i.test(location.pathname + location.hash);
        if (localConversation) {
            const lists = '.ml-list,.chat-msg-area__vlist,#ml-root';
            // Standalone QQ chat windows can use a different route. Only start
            // chat behavior after their own document contains a message list.
            if (!stopDiscovery) stopDiscovery = watchList(lists, () => {
                queueMicrotask(route);
                return () => queueMicrotask(route);
            });
            if (document.querySelector(lists)) next = 'conversation';
        } else if (stopDiscovery) {
            stopDiscovery(); stopDiscovery = undefined;
        }
        if (next === routeKey) return;
        if (routeKey) leave();
        routeKey = next;
        inChat = next === 'main/message' || next === 'chat' || next === 'conversation';
        if (!next) return;
        channel = new BroadcastChannel(channelName);
        channel.onmessage = ({data}) => {
            if (data === 'probe') report(true);
            else if (data === 'saved') refresh().catch(console.error);
        };
        refresh().catch(console.error);
    }
    onOptions(options => { ++generation; apply(options); });
    window.addEventListener('hashchange', route);
    const checkWidth = () => report();
    narrow.addEventListener('change', checkWidth);
    globalThis.navigation?.addEventListener('navigatesuccess', route);
    window.addEventListener('pagehide', () => {
        ended = true; stopDiscovery?.();
        leave(); inChat = false;
        window.removeEventListener('hashchange', route);
        narrow.removeEventListener('change', checkWidth);
        globalThis.navigation?.removeEventListener('navigatesuccess', route);
    }, {once:true});
    route();
}

export function sharedAppearanceChanged() {
    const channel = new BroadcastChannel(channelName);
    channel.postMessage('saved');
    channel.close();
}

let settingsChannel;
export function showAppearanceFeedback(view) {
    if (globalThis.LiteLoader?.plugins?.telegram_chat?.status === 'ready') {
        for (const key of ['message.mergeMessage', 'message.mergeMessageKeepTime']) {
            const control = view.querySelector('[data-config="' + key + '"]');
            control?.closest('li')?.classList.add('disabled-switch');
            if (control) control.title = '在「Telegram 风格聊天」中调整';
        }
    }
    settingsChannel?.close();
    const channel = settingsChannel = new BroadcastChannel(channelName);
    channel.onmessage = ({data}) => {
        if (!Array.isArray(data?.matches)) return;
        for (const name of data.matches) {
            const selector = name === 'sticky' || name === 'bottom' ? '.avatarSticky' :
                Object.hasOwn(keys, name) ? '[data-config="' + keys[name] + '"]' : null;
            if (!selector) continue;
            const title = view.querySelector(selector)?.closest('li')?.querySelector('h2');
            if (!title) continue;
            if (title.textContent.startsWith('❌')) title.textContent = title.textContent.slice('❌'.length);
            title.title = '已在本次 QQ 窗口中匹配并应用';
        }
    };
    channel.postMessage('probe');
}
