export type AppearanceMode = 'system' | 'light' | 'dark';

declare global {
    interface Window {
        betterLoaderAppearance: {
            get: () => AppearanceMode;
            set: (mode: AppearanceMode) => void;
            subscribe: (notify: () => void) => () => void;
        };
    }
}

// Run in the head before the stylesheet; the React bundle reads the same store.
const storageKey = 'betterloader-color';
const system = matchMedia('(prefers-color-scheme: dark)');
const subscribers = new Set<() => void>();
function readMode(fallback: AppearanceMode): AppearanceMode {
    try {
        const saved = localStorage.getItem(storageKey);
        return saved === 'light' || saved === 'dark' ? saved : 'system';
    } catch { return fallback; } // file URLs and storage-restricted browsers
}
let mode = readMode('system');
function apply() {
    const scheme = mode === 'system' ? (system.matches ? 'dark' : 'light') : mode;
    const root = document.documentElement;
    root.classList.toggle('dark', scheme === 'dark');
    root.classList.toggle('light', scheme === 'light');
    for (const tag of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"][data-scheme]')) {
        tag.media = tag.dataset.scheme === scheme ? 'all' : 'not all';
    }
}
function publish(next: AppearanceMode) {
    mode = next;
    apply();
    for (const notify of subscribers) notify();
}
window.betterLoaderAppearance = {
    get: () => mode,
    set(next) {
        try {
            if (next === 'system') localStorage.removeItem(storageKey);
            else localStorage.setItem(storageKey, next);
        } catch { /* The choice still applies to this page. */ }
        publish(next);
    },
    subscribe(notify) {
        subscribers.add(notify);
        return () => { subscribers.delete(notify); };
    }
};
apply();
system.addEventListener('change', apply);
window.addEventListener('storage', event => {
    if (event.key === storageKey || event.key === null) publish(readMode(mode));
});
window.addEventListener('pageshow', event => { if (event.persisted) publish(readMode(mode)); });
