import { messageGrouping, settings } from 'local://root/src/renderer/plugin-ui.js';

const slug = 'telegram_chat';
const defaults = { groups:true, floating:true, keepTime:false };
const { watchMessageGroups, refreshMessageGroups } = await messageGrouping();
const root = document.documentElement;
let stopGroups;

function apply(config) {
    stopGroups?.();
    root.toggleAttribute('data-lt-keep-time', config.groups && config.keepTime);
    stopGroups = config.groups ? watchMessageGroups(() => {}, config.floating) : undefined;
}

apply(await LiteLoader.api.config.get(slug, defaults));
window.addEventListener('pagehide', () => {
    stopGroups?.();
    root.removeAttribute('data-lt-keep-time');
}, {once:true});

export function onVueComponentMount(component) {
    refreshMessageGroups(component.vnode?.el);
}

export function onVueComponentUnmount(component) {
    refreshMessageGroups(component.vnode?.el);
}

export function onSettingWindowCreated(view) {
    return settings(view, slug, 'Telegram 风格聊天', defaults, [
        { key:'groups', label:'连续消息合并', type:'checkbox' },
        { key:'floating', label:'头像跟随消息组', type:'checkbox' },
        { key:'keepTime', label:'保留组内时间', type:'checkbox' }
    ], apply);
}
