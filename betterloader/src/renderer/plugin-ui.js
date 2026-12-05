export function messageGrouping() {
    return import('../common/chat-style/toolbox-message-groups.mjs');
}

export function resourceURL(file) {
    const pathname = file.startsWith('/') ? file : '/' + file.replaceAll('\\', '/');
    return 'local://' + pathname.split('/').map(encodeURIComponent).join('/');
}
export function windowControls() {
    const bar = document.querySelector('.window-control-area');
    if (bar || LiteLoader.os.platform === 'win32') return bar;
    const sidebar = document.querySelector('#app .container .sidebar');
    if (!sidebar) return null;
    const container = sidebar.closest('.container');
    let actions = container.querySelector(':scope > [data-bl-window-actions]');
    if (!actions) {
        actions = document.createElement('div');
        actions.dataset.blWindowActions = '';
        actions.setAttribute('role', 'group');
        actions.setAttribute('aria-label', '窗口操作');
        actions.style.cssText = 'position:fixed;inset-block-start:4px;inset-inline-end:12px;display:flex;gap:4px;z-index:99;app-region:no-drag';
        container.append(actions);
    }
    return actions;
}
export function notice(parent, text, error = false) {
    let element = parent.querySelector('[data-bl-notice]');
    if (!element) { element = document.createElement('p'); element.dataset.blNotice = ''; element.setAttribute('role', 'status'); parent.append(element); }
    element.textContent = text; element.style.color = error ? '#c44747' : 'inherit';
}
export async function settings(view, slug, title, defaults, fields, apply, validate) {
    const heading = document.createElement('h2'); heading.textContent = title;
    const form = document.createElement('form'); form.style.cssText = 'display:grid;gap:16px;max-width:620px;padding:16px';
    view.replaceChildren(heading, form);
    try {
        const config = await LiteLoader.api.config.get(slug, defaults); const controls = new Map();
        for (const field of fields) {
            const label = document.createElement('label'); label.style.cssText = 'display:grid;gap:6px';
            const text = document.createElement('span'); text.textContent = field.label; label.append(text);
            const input = document.createElement(field.type === 'textarea' ? 'textarea' : 'input');
            if (field.type !== 'textarea') input.type = field.type || 'text';
            if (field.type === 'checkbox') input.checked = !!config[field.key]; else input.value = config[field.key] ?? '';
            if (field.min !== undefined) input.min = field.min; if (field.max !== undefined) input.max = field.max;
            input.style.cssText = 'padding:8px;border:1px solid #8886;border-radius:6px;background:transparent;color:inherit';
            if (field.type === 'textarea') { input.rows = 14; input.spellcheck = false; }
            controls.set(field.key, { input, field }); label.append(input); form.append(label);
        }
        const save = document.createElement('button'); save.type = 'submit'; save.textContent = '保存设置'; form.append(save);
        form.addEventListener('submit', async event => {
            event.preventDefault(); if (save.disabled) return; save.disabled = true;
            try {
                const next = { ...config };
                for (const [key, { input, field }] of controls) next[key] = field.type === 'checkbox' ? input.checked : field.type === 'number' ? Number(input.value) : input.value;
                if (validate) await validate(next);
                if (await LiteLoader.api.config.set(slug, next) === false) throw new Error('设置未写入，请检查数据目录后重试。');
                if (apply) await apply(next);
                notice(view, '已保存。其他已打开窗口可通过「重载插件」应用设置。');
            } catch (error) { notice(view, error.message, true); } finally { save.disabled = false; }
        });
    } catch (error) { notice(view, error.message, true); }
}
export function style(id, text) {
    let element = document.getElementById(id);
    if (!element) { element = document.createElement('style'); element.id = id; document.head.append(element); }
    element.textContent = text; return element;
}
