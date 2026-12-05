import { settings, style } from 'local://root/src/renderer/plugin-ui.js';

const slug = 'mspring-theme';
const defaults = { themeColor: '#ad6680', backgroundOpacity: 100 };
const link = document.createElement('link');
link.rel = 'stylesheet';
link.id = 'bl-mspring-sheet';
link.href = new URL('./theme.css', import.meta.url).href;
document.head.insertBefore(link, document.getElementById('bl-custom-css'));

function apply({ themeColor, backgroundOpacity }) {
    const color = /^#[0-9a-f]{6}$/i.test(themeColor) ? themeColor : defaults.themeColor;
    const opacity = (Number.isFinite(backgroundOpacity) ? Math.max(0, Math.min(100, backgroundOpacity)) : 100) / 100;
    const linear = [1, 3, 5].map(index => parseInt(color.slice(index, index + 2), 16) / 255)
        .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    const luminance = 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
    const ink = (luminance + 0.05) / 0.05 >= 1.05 / (luminance + 0.05) ? '#000' : '#fff';
    const vars = style('bl-mspring-vars', `:root{--theme-color:${color};--background-color-light:rgba(255,255,255,${opacity});--background-color-dark:rgba(23,23,23,${opacity});--on-theme-text-color:${ink}}`);
    const custom = document.getElementById('bl-custom-css');
    if (custom) document.head.insertBefore(vars, custom);
}
apply(await LiteLoader.api.config.get(slug, defaults));

export function onSettingWindowCreated(view) {
    return settings(view, slug, 'MSpring', defaults, [
        { key: 'themeColor', label: '强调色', type: 'color' },
        { key: 'backgroundOpacity', label: '背景不透明度（0–100）', type: 'number', min: 0, max: 100 }
    ], apply);
}
