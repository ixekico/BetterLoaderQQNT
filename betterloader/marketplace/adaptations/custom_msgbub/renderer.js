// BetterLoader adaptation of LateDream's llqqnt-custom_msgbub (GPL-3.0).
const slug = 'custom_msgbub';
const fields = [
    ['sharedBubbleStyle', '所有气泡', '.msg-content-container', 'border-radius: 16px;'],
    ['selfBubbleStyle', '我的气泡', '.msg-content-container.container--self', 'background-color: #f192;'],
    ['othersBubbleStyle', '对方的气泡', '.msg-content-container.container--others', 'background-color: #696969aa;']
];
const defaults = { enableCMM: true, ...Object.fromEntries(fields.map(([key,,, value]) => [key, value])) };
let sheet;
function apply(config) {
    sheet ??= new CSSStyleSheet();
    sheet.replaceSync('');
    if (config.enableCMM) for (const [key,, selector] of fields) {
        const index = sheet.insertRule(selector + ' {}', sheet.cssRules.length);
        sheet.cssRules[index].style.cssText = config[key];
    }
    if (!document.adoptedStyleSheets.includes(sheet)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
}
const read = () => LiteLoader.api.config.get(slug, defaults);
await read().then(apply);
window.addEventListener('focus', async () => apply(await read()));

export async function onSettingWindowCreated(view) {
    const config = await read();
    const form = document.createElement('form');
    const enabled = document.createElement('input');
    enabled.type = 'checkbox';
    enabled.checked = config.enableCMM;
    const toggle = document.createElement('label');
    toggle.append(enabled, ' 启用气泡样式');
    form.append(toggle);
    const inputs = new Map();
    for (const [key, label] of fields) {
        const row = document.createElement('label');
        const input = document.createElement('textarea');
        input.rows = 2;
        input.value = config[key];
        row.append(label, input);
        inputs.set(key, input);
        form.append(row);
    }
    const picker = document.createElement('input');
    picker.type = 'file'; picker.accept = '.json,application/json';
    const importLabel = document.createElement('label');
    importLabel.append('导入旧版气泡配置', picker);
    const submit = document.createElement('button');
    submit.type = 'submit'; submit.textContent = '保存样式';
    const feedback = document.createElement('p');
    feedback.setAttribute('role', 'status');
    picker.onchange = async () => {
        const file = picker.files[0];
        if (!file) return;
        try {
            if (file.size > 128 * 1024) throw new Error('配置文件过大');
            const previous = JSON.parse(await file.text());
            if (typeof previous?.enableCMM !== 'boolean' || fields.some(([key]) => typeof previous[key] !== 'string')) throw new Error('请选择旧版气泡插件的 JSON 配置');
            enabled.checked = previous.enableCMM;
            for (const [key, input] of inputs) input.value = previous[key];
            feedback.textContent = '已读入旧样式，保存后生效。';
        } catch (err) { feedback.textContent = err.message; }
    };
    form.onsubmit = async event => {
        event.preventDefault();
        const next = { enableCMM: enabled.checked, ...Object.fromEntries([...inputs].map(([key,input]) => [key,input.value])) };
        submit.disabled = true;
        try {
            if (!await LiteLoader.api.config.set(slug,next)) throw new Error('写入样式配置失败');
            apply(next);
            feedback.textContent = '样式已保存。';
        } catch (err) { feedback.textContent = err.message; }
        finally { submit.disabled = false; }
    };
    form.append(importLabel, submit, feedback);
    const style = document.createElement('style');
    style.textContent = 'form,label{display:grid;gap:.5rem}form{gap:1rem;padding:1rem;color:var(--text_primary,CanvasText);font:14px system-ui}label:first-child{display:block}textarea,button,input{font:inherit;color:inherit}textarea{resize:vertical;padding:.5rem;background:var(--fill_light_primary,Canvas);border:1px solid var(--fill_standard_primary,GrayText);border-radius:6px}button{justify-self:start;padding:.4rem .9rem}p:empty{display:none}';
    const host = view.shadowRoot || view.attachShadow({ mode: 'open' });
    host.replaceChildren(style,form);
}
