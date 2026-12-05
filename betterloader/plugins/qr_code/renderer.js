import { notice } from 'local://root/src/renderer/plugin-ui.js';

async function decode(image) {
    const width = image.naturalWidth, height = image.naturalHeight;
    if (!width || !height) throw new Error('图片尚未载入。');
    const ratio = Math.min(1, 2048 / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * ratio));
    canvas.height = Math.max(1, Math.round(height * ratio));
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const frame = context.getImageData(0, 0, canvas.width, canvas.height);
    const { default: jsQR } = await import('./vendor/jsQR.mjs');
    const result = jsQR(frame.data, frame.width, frame.height);
    if (!result) throw new Error('未识别到二维码，请尝试原图。');
    return result.data;
}

function show(text, error = false) {
    const prior = document.getElementById('bl-qr-result');
    if (prior) { prior.close(); prior.remove(); }
    const dialog = document.createElement('dialog');
    dialog.id = 'bl-qr-result';
    dialog.setAttribute('aria-labelledby', 'bl-qr-heading');
    dialog.style.cssText = 'box-sizing:border-box;width:min(32rem,92vw);padding:1.25rem;color:inherit;background:var(--bg_bottom_standard,Canvas);border:1px solid #8888;border-radius:.6rem';
    const title = document.createElement('h2');
    title.id = 'bl-qr-heading'; title.textContent = error ? '识别失败' : '二维码内容';
    const output = document.createElement('textarea');
    output.setAttribute('aria-label', title.textContent);
    output.readOnly = true; output.value = text; output.rows = 5; output.style.cssText = 'display:block;width:100%;box-sizing:border-box;margin-bottom:1em';
    const close = document.createElement('button');
    close.textContent = '关闭'; close.autofocus = true; close.onclick = () => dialog.close();
    dialog.append(title, output, close);
    if (!error) {
        const copy = document.createElement('button'); copy.textContent = '复制';
        copy.onclick = async () => {
            try { await navigator.clipboard.writeText(text); copy.textContent = '已复制'; }
            catch { output.focus(); output.select(); copy.textContent = '请使用系统复制快捷键'; }
        };
        dialog.append(copy);
    }
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    document.body.append(dialog);
    dialog.showModal();
}

let busy = false;
async function read(image, file) {
    if (busy) return;
    busy = true;
    let url;
    try {
        if (file) {
            if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp'].includes(file.type))
                throw new Error('请选择 PNG、JPEG、WebP、GIF 或 BMP 图片。');
            if (file.size > 12 * 1024 * 1024) throw new Error('图片上限为 12 MiB。');
            image = new Image();
            url = URL.createObjectURL(file);
            image.src = url;
            await image.decode();
        }
        show(await decode(image));
    } catch (error) {
        show(error.name === 'SecurityError' ? '当前图片不允许读取像素，请在设置中选择本地原图。' : error.message, true);
    } finally {
        if (url) URL.revokeObjectURL(url);
        busy = false;
    }
}

function onContext(event) {
    if (!event.altKey || event.defaultPrevented) return;
    const image = event.composedPath().find(el => el instanceof HTMLImageElement);
    if (!image) return;
    event.preventDefault(); event.stopPropagation();
    void read(image);
}
document.addEventListener('contextmenu', onContext, true);
window.addEventListener('pagehide', () => document.removeEventListener('contextmenu', onContext, true), { once: true });

export function onSettingWindowCreated(view) {
    const title = document.createElement('h2'); title.textContent = '离线二维码识别';
    const label = document.createElement('label'); label.textContent = '选择本地图片 ';
    const input = document.createElement('input'); input.type = 'file'; input.accept = 'image/png,image/jpeg,image/webp,image/gif,image/bmp';
    input.onchange = () => {
        const file = input.files[0]; input.value = '';
        if (file) void read(null, file);
    };
    label.append(input);
    view.replaceChildren(title, label);
    notice(view, '也可按住 Alt 右击图片。识别结果以文本显示。');
}
