export function onSettingWindowCreated(view) {
    const form = document.createElement('form');
    const label = document.createElement('label');
    const source = document.createElement('input');
    source.type = 'file'; source.accept = '.wav,audio/wav';
    label.append('选择 WAV 音频', source);
    const convert = document.createElement('button');
    convert.type = 'submit'; convert.textContent = '转换为 SILK'; convert.disabled = true;
    const save = document.createElement('button'); save.type = 'button'; save.hidden = true; save.textContent = '保存 SILK';
    const feedback = document.createElement('p'); feedback.setAttribute('role','status');
    let output, filename;
    function clear() {
        output = null; save.hidden = true;
    }
    source.onchange = () => { clear(); feedback.textContent = ''; convert.disabled = !source.files.length; };
    form.onsubmit = async event => {
        event.preventDefault();
        const file = source.files[0];
        if (!file || convert.disabled) return;
        clear(); source.disabled = convert.disabled = true; feedback.textContent = '正在转换…';
        try {
            if (file.size > 24 * 1024 * 1024) throw new Error('请选择两分钟以内的 16 位 PCM WAV 文件');
            const result = await window.betterLoaderLocalSilk.encode(new Uint8Array(await file.arrayBuffer()));
            if (!form.isConnected) return;
            output = new Blob([result.data], {type:'application/octet-stream'});
            filename = file.name.replace(/\.wav$/i,'') + '.silk'; save.hidden = false;
            feedback.textContent = '已转换 · ' + (result.duration / 100).toFixed(2) + ' 秒';
        } catch (error) { feedback.textContent = error.message; }
        finally { source.disabled = convert.disabled = false; }
    };
    save.onclick = () => {
        if (!output) return;
        const link = document.createElement('a'), url = URL.createObjectURL(output);
        link.href = url; link.download = filename; link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    form.append(label, convert, save, feedback);
    const style = document.createElement('style');
    style.textContent = 'form,label{display:grid;gap:12px}form{padding:16px;color:var(--text_primary,CanvasText);font:14px system-ui}button,a{justify-self:start;font:inherit;padding:.4rem .8rem}p:empty{display:none}';
    const root = view.shadowRoot || view.attachShadow({mode:'open'});
    root.replaceChildren(style, form);
}
