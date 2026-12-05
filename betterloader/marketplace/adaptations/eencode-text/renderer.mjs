import { resourceURL } from 'local://root/src/renderer/plugin-ui.js';
import { encodeChain, decodeText } from './legacy.mjs';
const sdk = LiteLoader.plugins['euphony-message-model'];
const { MessageChain, PlainText } = await import(resourceURL(sdk.path.plugin + '/src/index.mjs'));

function renderConverter(view, selectedText = '') {
    const form = document.createElement('form');
    function field(title, input) {
        const label = document.createElement('label'); label.append(title,input); form.append(label);
    }
    const input = document.createElement('textarea'); input.rows = 4; input.maxLength = 2 * 1024 * 1024 + 40;
    input.value = selectedText;
    field('原文或 pge 密文',input);
    const key = document.createElement('input');
    key.type = 'password'; key.autocomplete = 'off'; key.spellcheck = false;
    field('原版 AES 文本密钥（32 字节）',key);
    const buttons = document.createElement('div');
    const encode = document.createElement('button'); encode.type = 'submit'; encode.textContent = '编码';
    const decode = document.createElement('button'); decode.type = 'submit'; decode.textContent = '解码';
    buttons.append(encode,decode); form.append(buttons);
    const output = document.createElement('textarea'); output.rows = 4; output.readOnly = true;
    field('结果',output);
    const copy = document.createElement('button'); copy.type = 'button'; copy.textContent = '复制结果'; copy.disabled = true;
    const status = document.createElement('p'); status.setAttribute('role','status');
    function reset() { output.value = ''; copy.disabled = true; status.textContent = ''; }
    form.oninput = reset;
    form.onsubmit = async event => {
        event.preventDefault();
        if (encode.disabled) return;
        reset(); encode.disabled = decode.disabled = input.disabled = key.disabled = true;
        try {
            if (event.submitter === decode) output.value = await decodeText(input.value.trim(),key.value);
            else output.value = await encodeChain(new MessageChain().append(new PlainText(input.value)),key.value);
            copy.disabled = !output.value;
        } catch (err) { status.textContent = err.message; }
        finally { encode.disabled = decode.disabled = input.disabled = key.disabled = false; }
    };
    copy.onclick = async () => {
        try { await navigator.clipboard.writeText(output.value); status.textContent = '已复制。'; }
        catch { output.focus(); output.select(); status.textContent = '已选中结果，可手动复制。'; }
    };
    form.append(copy,status);
    const style = document.createElement('style');
    style.textContent = 'form,label{display:grid;gap:.5rem}form{gap:1rem;padding:1rem;color:var(--text_primary,CanvasText);font:14px system-ui}input,textarea,button{font:inherit;color:inherit}input,textarea{padding:.5rem;background:var(--fill_light_primary,Canvas);border:1px solid var(--fill_standard_primary,GrayText);border-radius:6px}button{justify-self:start;padding:.4rem .8rem}div{display:flex;gap:.5rem}p:empty{display:none}';
    (view.shadowRoot || view.attachShadow({mode:'open'})).replaceChildren(style,form);
}

export function onSettingWindowCreated(view) { renderConverter(view); }

function updateToolbar() {
    for (const bar of document.querySelectorAll('.chat-func-bar')) {
        if (bar.querySelector('[data-eencode-text]')) continue;
        const actions = bar.firstElementChild;
        if (!actions) continue;
        const button = document.createElement('button');
        button.type = 'button'; button.dataset.eencodeText = ''; button.textContent = '文本编解码';
        button.onpointerdown = event => event.preventDefault();
        button.onclick = () => {
            if (document.querySelector('dialog[data-eencode-dialog]')) return;
            const selection = document.getSelection()?.toString() || '';
            const dialog = document.createElement('dialog'), close = document.createElement('button');
            dialog.dataset.eencodeDialog = ''; dialog.setAttribute('aria-label','歪比巴卜文本编解码');
            const content = document.createElement('div');
            renderConverter(content, selection);
            close.type = 'button'; close.textContent = '关闭'; close.onclick = () => dialog.close();
            dialog.append(content,close); document.body.append(dialog);
            dialog.onclose = () => { dialog.remove(); if (button.isConnected) button.focus({preventScroll:true}); };
            dialog.showModal();
        };
        actions.append(button);
    }
}
let toolbarFrame = 0;
export function onVueComponentMount() {
    if (!toolbarFrame) toolbarFrame = requestAnimationFrame(() => { toolbarFrame = 0; updateToolbar(); });
}
onVueComponentMount();
