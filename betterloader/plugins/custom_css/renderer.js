import { notice, settings, style } from 'local://root/src/renderer/plugin-ui.js';

const slug = 'custom_css';
const defaults = { css: '' };
// These properties accept colors, dimensions, layout and text metrics, not URLs.
const properties = /^(?:color|background-color|opacity|display|visibility|font-(?:size|style|weight)|line-height|letter-spacing|word-spacing|text-(?:align|indent|transform|decoration-(?:color|style|line|thickness))|white-space|(?:box-sizing|vertical-align)|(?:min-|max-)?(?:width|height|inline-size|block-size)|(?:margin|padding)(?:-(?:top|right|bottom|left|inline|block)(?:-(?:start|end))?)?|(?:row-|column-)?gap|border(?:-(?:top|right|bottom|left|inline|block|start|end)){0,2}-(?:width|style|color|radius))$/;

function validate({ css }) {
    if (typeof css !== 'string' || new TextEncoder().encode(css).byteLength > 256 * 1024) throw new Error('样式上限为 256 KiB。');
    if (!css.trim()) return '';
    if (/@import/i.test(css)) throw new Error('离线样式不支持 @import。');
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    if (!sheet.cssRules.length) throw new Error('未读到有效的 CSS 规则。');
    const inspect = rules => {
        for (const rule of rules) {
            if (rule.type === CSSRule.MEDIA_RULE) { inspect(rule.cssRules); continue; }
            if (rule.type !== CSSRule.STYLE_RULE || rule.cssRules?.length) throw new Error('仅支持普通选择器和 @media。');
            if (!rule.style.length) throw new Error('选择器内没有有效的样式。');
            for (const key of rule.style) {
                if (properties.test(key)) continue;
                // Theme color/spacing tokens may not carry arbitrary resource-valued expressions.
                const value = rule.style.getPropertyValue(key).trim();
                if (key.startsWith('--') && /^(?:#[0-9a-f]{3,8}|-?(?:\d*\.)?\d+(?:%|px|rem|em)?)$/i.test(value)) continue;
                throw new Error('不支持的离线样式属性：' + key);
            }
        }
    };
    inspect(sheet.cssRules);
    return Array.from(sheet.cssRules, rule => rule.cssText).join('\n');
}

function apply(css) {
    if (!css) { document.getElementById('bl-custom-css')?.remove(); return; }
    document.head.append(style('bl-custom-css', css));
}

let initialError = '';
try { apply(validate(await LiteLoader.api.config.get(slug, defaults))); }
catch (error) { initialError = error.message; }

export async function onSettingWindowCreated(view) {
    let canonical;
    await settings(view, slug, '自定义 CSS', defaults, [
        { key: 'css', label: '离线 CSS · 支持颜色、字号、间距和边框；清空即可移除', type: 'textarea' }
    ], () => { apply(canonical); initialError = ''; }, config => { canonical = validate(config); });
    if (initialError) notice(view, '已跳过旧样式。' + initialError, true);
}
