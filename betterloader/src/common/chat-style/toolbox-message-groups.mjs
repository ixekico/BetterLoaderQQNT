import { watchList } from './toolbox-list-mount.mjs';
import { trackGroupAvatar } from './toolbox-group-avatar.mjs';

const listRoot = '.ml-list,.message-list,[role="log"]';
const lists = listRoot + ',.chat-msg-area__vlist,#ml-root';
const rowSelector = '.ml-item,.message-list-item,.message-list__item,[data-message-row],.message,.message-container';
const separator = '[role="separator"],.time-divider,.date-divider,[data-day-divider]';
const system = '.gray-tip,.gray-tip-message,.system-message,.message--system,[data-system-message]';
const divider = separator + ',' + system;
const embedded = 'blockquote,.reply-element,.reply-container,.forward-msg,.forward-card';
const author = '.avatar-span,.message-avatar,.user-avatar-container,.user-name,.message-name';
const videoSurface = '.video-element,.video-msg-container,video';
const bubble = '.msg-content-container,.message-bubble,.bubble-content,' + videoSurface;
const interior = '.message-content__wrapper,' + bubble + ',' + embedded;
const self = '.message-container--self,[data-is-self="true"]';
const senderAttrs = ['data-sender-uid','data-sender-uin','data-sender-id'];
const idAttrs = ['data-uid','data-uin','data-user-id'];
const rendered = new WeakMap();
const listeners = new Map();

// The toolbox's existing visible-list callback knows the sender before every
// skin exposes it on the avatar. Tie that identity to this rendering of a row.
export function bindRenderedSender(element, recordId, senderId, anonymous) {
    if (!element || recordId == null) return;
    const key = String(recordId);
    let holder = element;
    while (holder && holder.id !== key && holder.getAttribute('data-msg-id') !== key &&
        holder.getAttribute('data-message-id') !== key) holder = holder.parentElement;
    if (!holder) return;
    const id = anonymous ? undefined : account(senderId);
    const previous = rendered.get(element);
    if (previous?.holder === holder && previous.key === key && previous.id === id) return;
    const binding = {holder,key,id};
    rendered.set(holder,binding);
    rendered.set(element,binding);
    refreshMessageGroups(holder);
}

export function refreshMessageGroups(element) {
    if (!(element instanceof Node)) return;
    for (const [list, schedule] of listeners) if (list.contains(element)) schedule();
}

// Only a personal account key can identify an incoming group message. Names,
// shared default portraits and other message contents do not identify a sender.
function account(value) {
    if (typeof value !== 'string' && typeof value !== 'number') return;
    const id = String(value);
    if (id && id !== '0') return 'account:' + id;
}
function portraitAccount(image) {
    if (!image) return;
    const url = URL.parse(image.currentSrc || image.getAttribute('src'),document.baseURI);
    if (!url) return;
    if (url.protocol === 'appimg:' && url.hostname === 'avatar') return account(url.searchParams.get('uid') || url.searchParams.get('uin'));
    if (!/^https?:$/.test(url.protocol) || !/^(?:q\d?|thirdqq)\.qlogo\.cn$/.test(url.hostname)) return;
    const id = url.pathname === '/headimg_dl' ? url.searchParams.get('dst_uin') :
        url.searchParams.get('b') === 'qq' ? url.searchParams.get('nk') : null;
    if (/^[1-9]\d{4,15}$/.test(id || '')) return account(id);
}

// Separators and notices belong to the timeline only outside the message body.
// Players, quoted messages and cards can render their own dividers.
function hasBoundary(row, selector) {
    return row.matches(selector) || [...row.querySelectorAll(selector)].some(node => !node.closest(interior));
}

function messageInfo(row) {
    if (hasBoundary(row,system)) return;
    const message = row.matches('.message') ? row : row.querySelector('.message');
    const container = row.matches('.message-container') ? row : row.querySelector('.message-container');
    const surface = container || message || row;
    const body = [...surface.querySelectorAll(bubble)].find(el => !el.closest(embedded));
    const player = body?.matches(videoSurface) ? body : body?.querySelector(videoSurface);
    const media = player && !player.closest(embedded) ? player : null;
    const outgoing = !!(row.matches(self) || container?.matches(self) ||
        body?.closest('.container--self') || media?.classList.contains('container--self'));
    // Older toolbox renderers already associate a visible bubble with its view
    // component. Read only the sender field; keep the record out of the DOM.
    for (const el of new Set([message, container, row, body, media])) {
        const views = el?.__VUE__;
        if (!Array.isArray(views)) continue;
        for (const view of views) {
            const model = view?.props?.msgRecord || view?.provides?.msgRecord?.value;
            if (model?.anonymousExtInfo?.anonymousNick) return;
            const alternate = account(model?.senderUin);
            const id = account(model?.senderUid) || alternate;
            if (id) return { id:outgoing ? 'self' : id, alternate:outgoing ? undefined : alternate, outgoing, body };
        }
    }
    const holder = (message || row).closest('[data-msg-id],[data-message-id],[id]');
    for (const el of [row, message, container, holder]) {
        const binding = rendered.get(el);
        if (binding && binding.holder.contains(el) && (binding.holder.id === binding.key ||
            binding.holder.getAttribute('data-msg-id') === binding.key || binding.holder.getAttribute('data-message-id') === binding.key)) {
            return binding.id ? {id:outgoing ? 'self' : binding.id,outgoing,body} : undefined;
        }
    }
    if (outgoing) return {id:'self',outgoing:true,body};
    for (const el of [row, message, container, ...surface.querySelectorAll(author)]) {
        if (!el || el.closest(embedded) || body?.contains(el)) continue;
        for (const name of senderAttrs) {
            const id = account(el.getAttribute(name));
            if (id) return {id,outgoing:false,body};
        }
        if (el.matches(author)) {
            for (const node of [el, ...el.querySelectorAll('[data-uid],[data-uin],[data-user-id]')]) {
                for (const name of idAttrs) {
                    const id = account(node.getAttribute(name));
                    if (id) return {id,outgoing:false,body};
                }
            }
        }
    }
    const avatar = [...surface.querySelectorAll('.avatar-span img,.message-avatar img,.user-avatar-container img,img.message-avatar,img.avatar')]
        .find(el => !body?.contains(el) && !el.closest(embedded));
    const id = portraitAccount(avatar);
    if (id) return {id,outgoing:false,body};
    if (surface.closest('.buddy-chat,.private-chat,[data-chat-type="friend"],[data-chat-type="private"]') &&
        (surface.matches('.message-container--other') || body?.classList.contains('container--others'))) {
        return {id:'direct-peer',outgoing:false,body};
    }
}

const continuation = ':is([data-lt-group="middle"],[data-lt-group="last"])';
const continues = ':is([data-lt-group="first"],[data-lt-group="middle"])';
const layout = ':is(.message,.message-container,.message-content__wrapper)';
const css = `
    ${continues} [data-lt-avatar] {visibility:hidden!important;block-size:0!important;min-block-size:0!important;margin-block:0!important;padding-block:0!important}
    [data-lt-group="last"] [data-lt-avatar] {align-self:flex-end!important}
    [data-lt-group] [data-lt-muted-avatar] {visibility:hidden!important}
    [data-lt-group] [data-lt-avatar][data-lt-floating] {
        visibility:visible!important;block-size:var(--lt-avatar-size)!important;
        translate:0 var(--lt-avatar-y,0px)!important;z-index:1
    }
    ${continues} [data-lt-avatar][data-lt-floating] {margin-block-end:calc(0px - var(--lt-avatar-size))!important}
    [data-lt-avatar-layer] {overflow:visible!important;contain:var(--lt-avatar-contain,none)!important;z-index:1}
    ${continuation} [data-lt-author] {display:none!important}
    ${continuation}, ${continuation} ${layout} {margin-block-start:0!important;padding-block-start:0!important}
    ${continues}, ${continues} ${layout} {margin-block-end:0!important;padding-block-end:0!important}
    :is([data-lt-shell="middle"],[data-lt-shell="last"]) {margin-block-start:0!important;padding-block-start:0!important}
    :is([data-lt-shell="first"],[data-lt-shell="middle"]) {margin-block-end:0!important;padding-block-end:0!important}
    ${continuation} [data-lt-bubble] {margin-block-start:2px!important}
    ${continues} [data-lt-bubble] {margin-block-end:0!important}
    /* anti_recall places its label below the highlighted box, outside normal flow. */
    [data-lt-group] .message-content-recalled-parent:has(> .message-content-recalled:not([hidden])) {
        --lt-recall-gap:6px; --lt-recall-pad:4px; --lt-recall-line:max(18px,1.25rem);
        margin-block-end:calc(var(--lt-recall-gap) + var(--lt-recall-line) + 2 * var(--lt-recall-pad) + 2px)!important;
    }
    [data-lt-group] .message-content-recalled-parent > .message-content-recalled:not([hidden]) {
        top:calc(100% + var(--lt-recall-gap)); padding-block:var(--lt-recall-pad); line-height:var(--lt-recall-line);
    }
    ${continuation}[data-lt-side="in"] [data-lt-bubble] {border-start-start-radius:4px!important}
    ${continues}[data-lt-side="in"] [data-lt-bubble] {border-end-start-radius:4px!important}
    ${continuation}[data-lt-side="out"] [data-lt-bubble] {border-start-end-radius:4px!important}
    ${continues}[data-lt-side="out"] [data-lt-bubble] {border-end-end-radius:4px!important}
    html:not([data-lt-keep-time]) ${continuation} .message__timestamp {display:none!important}
`;

export function watchMessageGroups(confirmed, floating = false) {
    const sheet = document.createElement('style');
    sheet.textContent = css;
    document.head.append(sheet);
    const stop = watchList(lists, list => {
        const tracker = floating ? trackGroupAvatar(list,confirmed) : null;
        let frame = 0, verified = false, marked = new Map(), shells = new Set();
        function clear(parts) {
            parts.row.removeAttribute('data-lt-group');
            parts.row.removeAttribute('data-lt-side');
            parts.body?.removeAttribute('data-lt-bubble');
            parts.avatar?.removeAttribute('data-lt-avatar');
            parts.label?.removeAttribute('data-lt-author');
        }
        function group() {
            frame = 0;
            const next = new Map(), runs = [];
            let previous, outer, run;
            // Virtual scroll can give each message its own positioning wrapper.
            // Walk the rendered sequence without moving any host-owned nodes.
            for (const node of list.querySelectorAll(rowSelector + ',' + divider)) {
                if (outer?.contains(node)) continue;
                if (node.closest(embedded)) continue;
                outer = node;
                const info = messageInfo(node);
                if (!info) { previous = undefined; continue; }
                const lane = node.closest(listRoot) || list;
                const current = {row:node, lane, ...info};
                if (previous && !hasBoundary(node,separator) &&
                    (previous.id === current.id || previous.id === current.alternate || previous.alternate === current.id) &&
                    previous.outgoing === current.outgoing && previous.lane === lane) {
                    if (previous.part !== 'last') { run = [previous]; runs.push(run); }
                    run.push(current);
                    previous.part = previous.part === 'last' ? 'middle' : 'first';
                    current.part = 'last';
                    next.set(previous.row,previous);
                    next.set(current.row,current);
                }
                previous = current;
            }
            for (const [row, parts] of marked) {
                if (!next.has(row)) clear(parts);
            }
            const nextShells = new Set();
            for (const parts of next.values()) {
                const {row,part,outgoing,body} = parts;
                const surface = row.querySelector('.message-container') || row;
                const headerPart = selector => [...surface.querySelectorAll(selector)].find(el => !body?.contains(el) && !el.closest(embedded));
                parts.avatar = headerPart('.avatar-span,.message-avatar,.user-avatar-container,img.avatar,.avatar-img');
                parts.label = headerPart('.user-name,.message-name,.sender-name');
                const old = marked.get(row);
                if (old && (old.body !== body || old.avatar !== parts.avatar || old.label !== parts.label)) clear(old);
                if (row.dataset.ltGroup !== part) row.dataset.ltGroup = part;
                const side = outgoing ? 'out' : 'in';
                if (row.dataset.ltSide !== side) row.dataset.ltSide = side;
                body?.toggleAttribute('data-lt-bubble',true);
                parts.avatar?.toggleAttribute('data-lt-avatar',true);
                parts.label?.toggleAttribute('data-lt-author',true);
                // QQ can put row spacing on a positioning wrapper. Keep its
                // dimensions and virtual-scroll transform under QQ's control.
                for (let shell = row.parentElement; shell && shell !== list && !shell.matches(listRoot) && shell.childElementCount === 1; shell = shell.parentElement) {
                    nextShells.add(shell);
                    if (shell.dataset.ltShell !== part) shell.dataset.ltShell = part;
                }
            }
            for (const shell of shells) if (!nextShells.has(shell)) shell.removeAttribute('data-lt-shell');
            shells = nextShells;
            marked = next;
            tracker?.update(runs);
            if (!verified) {
                for (const parts of marked.values()) {
                    if (parts.part === 'first' || !parts.body?.getClientRects().length) continue;
                    const style = getComputedStyle(parts.body);
                    const corner = parts.outgoing ? style.borderStartEndRadius : style.borderStartStartRadius;
                    if (corner === '4px') { confirmed('merge'); verified = true; break; }
                }
            }
        }
        function schedule() { if (!frame) frame = requestAnimationFrame(group); }
        listeners.set(list,schedule);
        const observer = new MutationObserver(records => {
            if (frame) return;
            const changed = records.some(record => record.type === 'attributes' ?
                record.attributeName !== 'src' || record.target.closest(author) || record.target.matches('img.avatar') :
                [...record.addedNodes,...record.removedNodes].some(node => node.nodeType === Node.ELEMENT_NODE));
            if (changed) schedule();
        });
        observer.observe(list,{childList:true,subtree:true,attributes:true,
            attributeFilter:['id','src','data-msg-id',...senderAttrs,...idAttrs,'data-is-self','data-system-message']});
        group();
        return () => {
            tracker?.dispose();
            listeners.delete(list); observer.disconnect(); cancelAnimationFrame(frame);
            for (const parts of marked.values()) clear(parts);
            for (const shell of shells) shell.removeAttribute('data-lt-shell');
            // A virtualizer may have copied a decorated media surface since the last frame.
            for (const attr of ['data-lt-group','data-lt-side','data-lt-bubble','data-lt-author','data-lt-avatar','data-lt-shell']) {
                for (const node of list.querySelectorAll('[' + attr + ']')) node.removeAttribute(attr);
            }
        };
    });
    return () => { stop(); sheet.remove(); };
}
