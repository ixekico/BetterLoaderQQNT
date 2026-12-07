import { watchList } from './toolbox-list-mount.mjs';

const lists = '.ml-list,.message-list,.chat-msg-area__vlist,#ml-root,[role="log"]';
const messages = '.message,.message-container';
const embedded = '.reply-element,.reply-container,.forward-msg,.forward-card';
const labelSelector = 'time[data-bl-toolbox-time]';
const rowSelector = '.ml-item,.message-list-item,.message-list__item,[data-message-row]';
const cached = new WeakMap();
const refreshers = new Map();
const formats = { '1':'numeric', '2':'2-digit' };
const relativeUnits = [[31536000,'年'],[2592000,'个月'],[86400,'天'],[3600,'小时'],[60,'分钟'],[1,'秒']];
const fullTime = new Intl.DateTimeFormat('zh-CN',{timeStyle:'full',dateStyle:'full'});

function rowKey(element) {
    const row = element.closest(rowSelector);
    return row?.dataset.msgId || row?.dataset.messageId || row?.id || '';
}

function asTimestamp(value) {
    if (typeof value !== 'number' && typeof value !== 'string') return;
    const time = Number(value);
    if (time > 0 && Number.isFinite(time) && time <= 8640000000000000) return time < 1e12 ? time * 1000 : time;
}

export function noteMessageTime(element, value) {
    const time = asTimestamp(value);
    if (!time) return;
    const key = rowKey(element);
    const previous = cached.get(element);
    if (previous?.key === key && previous.time === time) return;
    cached.set(element,{key,time});
    for (const [list, schedule] of refreshers) if (list.contains(element)) schedule();
}

function messageTime(element) {
    const box = element.querySelector('.message-container');
    for (const node of [element,box]) {
        for (const view of Array.isArray(node?.__VUE__) ? node.__VUE__ : []) {
            const time = asTimestamp(view?.props?.msgRecord?.msgTime ?? view?.provides?.msgRecord?.value?.msgTime);
            if (time) return time;
        }
        const local = cached.get(node);
        if (local?.key === rowKey(element)) return local.time;
    }
    const row = element.closest(rowSelector);
    return asTimestamp(row?.dataset.msgTime ?? element.dataset.msgTime);
}

function formatter(config) {
    const date = config.showMsgTimeDateFormat || '000', clock = config.showMsgTimeFormat || '220';
    const absolute = new Intl.DateTimeFormat('zh-CN',{
        year:formats[date[0]],month:formats[date[1]],day:formats[date[2]],
        hour:formats[clock[0]],minute:formats[clock[1]],second:formats[clock[2]],
        hourCycle:'h23',timeZoneName:config.showMsgTimeZone ? 'shortOffset' : undefined
    });
    if (!config.showMsgElapsedTime) return time => absolute.format(time);
    return time => {
        const seconds = Math.floor((Date.now() - time) / 1000);
        for (const [size,unit] of relativeUnits) if (seconds >= size) return Math.floor(seconds/size)+' '+unit+'前';
        return '刚刚';
    };
}

export function watchMessageTimes(initial) {
    let config = initial, format = formatter(initial), timer;
    const sheet = document.createElement('style');
    sheet.textContent = `
        time[data-bl-toolbox-time] { display:inline-block; flex:none; align-self:flex-end; margin-inline:4px;
            color:var(--text_secondary, currentColor); opacity:.8; font-size:11px; line-height:16px; white-space:nowrap; text-decoration:none; }
    `;
    document.head.append(sheet);
    const stop = watchList(lists,list=>{
        let frame = 0;
        const rendered = new Map();
        function draw() {
            frame = 0;
            const renderedNow = new Map();
            for (const element of list.querySelectorAll(messages)) {
                if ((element.matches('.message-container') && element.closest('.message')) || element.closest(embedded)) continue;
                const timestamp = messageTime(element);
                if (!timestamp) continue;
                const sender = config.showMsgTimeToSenderName && element.querySelector('.user-name');
                const insideGroup = element.closest('[data-lt-group="middle"],[data-lt-group="last"]');
                const target = sender && !insideGroup ? sender :
                    element.querySelector('.message-content__wrapper,.msg-content-container,.message-bubble');
                if (!target) continue;
                const label = rendered.get(element) || document.createElement('time');
                label.dataset.blToolboxTime = '';
                const time = new Date(timestamp);
                const dateTime = time.toISOString();
                if (label.dateTime !== dateTime) {
                    label.dateTime = dateTime;
                    label.title = fullTime.format(time);
                }
                const displayed = format(timestamp);
                if (label.textContent !== displayed) label.textContent = displayed;
                if (label.parentElement !== target) target.append(label);
                renderedNow.set(element,label);
            }
            for (const [element,label] of rendered) if (!renderedNow.has(element)) label.remove();
            rendered.clear();
            for (const item of renderedNow) rendered.set(...item);
        }
        function schedule() { if (!frame) frame = requestAnimationFrame(draw); }
        const observer = new MutationObserver(records=>{
            if (records.some(record => record.type === 'attributes' ||
                [...record.addedNodes,...record.removedNodes].some(node=>node instanceof Element && !node.matches(labelSelector)))) schedule();
        });
        observer.observe(list,{childList:true,subtree:true,attributes:true,attributeFilter:['id','data-msg-id','data-message-id','data-msg-time','data-lt-group']});
        refreshers.set(list,schedule);
        draw();
        return ()=>{
            refreshers.delete(list);
            observer.disconnect();
            cancelAnimationFrame(frame);
            for (const label of rendered.values()) label.remove();
        };
    });
    const change = options => {
        config = options;
        format = formatter(options);
        clearInterval(timer);
        const refresh = () => { for (const schedule of refreshers.values()) schedule(); };
        refresh();
        if (options.showMsgElapsedTime) timer = setInterval(refresh,30000);
    };
    change(initial);
    return {
        update:change,
        stop() { clearInterval(timer); stop(); sheet.remove(); }
    };
}
