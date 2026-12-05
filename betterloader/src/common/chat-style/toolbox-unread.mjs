import { watchList } from "./toolbox-list-mount.mjs";

// Only decorate a truncated badge when QQ already exposes its full count.
const lists = '.recent-contact-list,.recent-contact';
const badge = '.summary-bubble';
const leaf = '.q-badge-num,.q-badge__num,.q-badge__text';
const attributes = ['data-count','data-unread-count','aria-label','title'];

function exactCount(container, node) {
    for (const element of [node, node.parentElement, container]) {
        for (const attribute of attributes) {
            const value = element.getAttribute(attribute)?.trim();
            if (!value || value.length > 32) continue;
            const match = /^(?:(?:共|有)?\s*(\d{1,9})\s*(?:条未读(?:消息)?|unread messages?)|未读(?:消息)?\s*[：:]?\s*(\d{1,9})\s*条?)$/i.exec(value);
            const count = match?.[1] || match?.[2] || (/^data-/.test(attribute) && /^\d{1,9}$/.test(value) ? value : null);
            if (count && Number(count) > 99) return String(Number(count));
        }
    }
}

export function watchUnread(confirmed) {
    const sheet = document.createElement('style');
    sheet.textContent = '[data-lt-unread-count]{font-size:0!important}[data-lt-unread-count]::after{content:attr(data-lt-unread-count);font-size:var(--font_size_2,12px)}';
    document.head.append(sheet);
    function update(container) {
        const node = container.querySelector(leaf);
        if (!node || node.childElementCount) return;
        const count = /^(?:99\+|99＋)$/.test(node.textContent.trim()) && exactCount(container,node);
        if (count) {
            node.dataset.ltUnreadCount = count;
            if (getComputedStyle(node,'::after').content === '"' + count + '"') confirmed('unread');
        } else node.removeAttribute('data-lt-unread-count');
    }
    function onChanges(records) {
        const dirty = new Set();
        for (const record of records) {
            const target = record.target.nodeType === Node.TEXT_NODE ? record.target.parentElement : record.target;
            const parent = target?.closest(badge);
            if (parent) dirty.add(parent);
            for (const added of record.addedNodes) {
                if (!(added instanceof Element)) continue;
                if (added.matches(badge)) dirty.add(added);
                else for (const item of added.querySelectorAll(badge)) dirty.add(item);
            }
        }
        for (const item of dirty) if (item.isConnected) update(item);
    }
    const stop = watchList(lists, list => {
        const changes = new MutationObserver(onChanges);
        list.querySelectorAll(badge).forEach(update);
        changes.observe(list,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:attributes});
        return () => {
            changes.disconnect();
            list.querySelectorAll('[data-lt-unread-count]').forEach(node => node.removeAttribute('data-lt-unread-count'));
        };
    });
    return () => { stop(); sheet.remove(); };
}
