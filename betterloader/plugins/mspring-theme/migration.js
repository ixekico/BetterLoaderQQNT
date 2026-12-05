const fs = require('node:fs');
const path = require('node:path');

function migrate(directory, save) {
    const old = path.join(directory, 'settings.json');
    if (fs.existsSync(path.join(directory, 'config.json')) || !fs.existsSync(old)) return false;
    const info = fs.lstatSync(old);
    if (fs.lstatSync(directory).isSymbolicLink() || !info.isFile() || info.size > 4 * 1024 * 1024)
        throw new Error('旧主题配置不是本地普通文件或超过 4 MiB。');
    const value = JSON.parse(fs.readFileSync(old, 'utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('旧主题配置不是对象。');
    const opacity = typeof value.backgroundOpacity === 'number' || typeof value.backgroundOpacity === 'string' && value.backgroundOpacity.trim()
        ? Number(value.backgroundOpacity) : NaN;
    const next = {
        themeColor: /^#[0-9a-f]{6}$/i.test(value.themeColor) ? value.themeColor : '#ad6680',
        backgroundOpacity: Number.isFinite(opacity) ? Math.max(0, Math.min(100, opacity)) : 100
    };
    if (save(next) === false) throw new Error('未能保存迁移后的主题配置。');
    return true;
}
module.exports = { migrate };
