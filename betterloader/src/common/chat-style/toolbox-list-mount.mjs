// QQ mounts conversation lists lazily and can keep another pane mounted.
export function watchList(selector, attach) {
    const active = new Map();
    function add(list) {
        if (!list.isConnected) return;
        for (const [existing, detach] of active) {
            if (existing.contains(list)) return;
            if (list.contains(existing)) { detach(); active.delete(existing); }
        }
        active.set(list,attach(list));
    }
    const mount = new MutationObserver(records => {
        for (const [list,detach] of active) {
            if (!list.isConnected) { detach(); active.delete(list); }
        }
        for (const record of records) {
            // A mounted list has its own observer for message traffic.
            if (record.target instanceof Element && record.target.closest(selector)) {
                if ([...active.keys()].some(list => list.contains(record.target))) continue;
            }
            for (const el of record.addedNodes) {
                if (!(el instanceof Element) || !el.isConnected) continue;
                if (el.matches(selector)) add(el);
                else el.querySelectorAll(selector).forEach(add);
            }
        }
    });
    mount.observe(document,{childList:true,subtree:true});
    document.querySelectorAll(selector).forEach(add);
    return () => {
        mount.disconnect();
        for (const detach of active.values()) detach();
        active.clear();
    };
}
