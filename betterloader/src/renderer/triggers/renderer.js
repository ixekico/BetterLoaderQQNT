import { mountSettings } from './selector/setting.js';

let active, observer;
function mount() {
    if (active?.connected()) return;
    active?.dispose();
    active = mountSettings();
}
function leave() {
    observer?.disconnect(); observer = undefined;
    active?.dispose(); active = undefined;
}
function route() {
    if (!location.hash.includes('#/setting')) { leave(); return; }
    if (!observer) {
        observer = new MutationObserver(mount);
        observer.observe(document,{childList:true,subtree:true});
    }
    mount();
}
route();
window.addEventListener('hashchange',route);
globalThis.navigation?.addEventListener('navigatesuccess',route);
window.addEventListener('unload',leave,{once:true});
