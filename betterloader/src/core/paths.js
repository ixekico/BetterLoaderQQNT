const fs = require('node:fs');
const path = require('node:path');

function assertSlug(slug) {
    if (typeof slug !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/.test(slug) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(slug) || Object.hasOwn(Object.prototype, slug) || slug === 'prototype') {
        throw new Error('无效插件标识');
    }
    return slug;
}
function assertPluginSlug(slug) {
    if (assertSlug(slug).toLowerCase() === 'liteloader') throw new Error('插件标识与框架配置重名');
    return slug;
}
function isInside(root, target) {
    const relative = path.relative(root, target);
    return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}
function contained(root, target) {
    const resolved = path.resolve(root, target);
    if (!isInside(root, resolved)) throw new Error('路径超出允许目录');
    return resolved;
}
// Windows can resolve all junctions in one OS operation. Keep Node's portable
// resolver on POSIX (including environments without procfs).
function canonicalPath(file) {
    return process.platform === 'win32' ? fs.realpathSync.native(file) : fs.realpathSync(file);
}
// The boundary is already canonical. Always resolve the target itself.
function realPathInside(realRoot, target) {
    const realTarget = canonicalPath(target);
    if (!isInside(realRoot, realTarget)) throw new Error('路径包含越界符号链接');
    return realTarget;
}
// Check existing ancestors too: a lexically safe path can contain a junction.
function assertRealInside(root, target) {
    const resolved = contained(root, target);
    const realRoot = canonicalPath(root);
    let ancestor = resolved;
    // A dangling symlink is an existing ancestor too; realpath must reject it.
    while (!fs.lstatSync(ancestor, { throwIfNoEntry: false })) {
        const parent = path.dirname(ancestor);
        if (parent === ancestor) throw new Error('找不到路径父目录');
        ancestor = parent;
    }
    realPathInside(realRoot, ancestor);
    return resolved;
}
function safeRelative(value) {
    if (typeof value === 'string') value = value.replace(/^(\.\/)+/, '');
    if (typeof value !== 'string' || !value || /[\\:<>"|?*\x00-\x1f]/.test(value) || value.replace(/\/$/, '').split('/').some(p => !p || /[. ]$/.test(p) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(p))) {
        throw new Error('无效相对路径');
    }
    return value;
}
module.exports = { assertSlug, assertPluginSlug, isInside, contained, canonicalPath, realPathInside, assertRealInside, safeRelative };
