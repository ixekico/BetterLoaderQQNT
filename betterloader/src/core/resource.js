const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { assertRealInside, isInside } = require('./paths.js');
function resolveResource(input, roots, blocked = [], publicRoots = Object.values(roots)) {
    const url = new URL(input);
    if (url.protocol !== 'local:' || url.username || url.password || url.port) throw new Error('资源协议无效');
    const pathname = decodeURIComponent(url.pathname);
    if (pathname.includes('\0')) throw new Error('资源路径无效');
    let candidate;
    if (url.hostname === 'root' || url.hostname === 'profile') candidate = path.resolve(roots[url.hostname], `.${pathname}`);
    else if (!url.hostname) candidate = process.platform === 'win32' ? pathname.replace(/^\/([a-z]:)/i, '$1') : pathname;
    else throw new Error('不允许网络资源地址');
    const allowed = publicRoots.filter(root => isInside(root, candidate)).sort((a, b) => path.resolve(b).length - path.resolve(a).length)[0];
    if (!allowed) throw new Error('资源超出框架与插件目录');
    const resolved = fs.realpathSync(assertRealInside(allowed, candidate));
    if (!fs.statSync(resolved).isFile()) throw new Error('资源不是普通文件');
    const privateFile = blocked.some(root => isInside(fs.existsSync(root) ? fs.realpathSync(root) : root, resolved));
    if (privateFile || path.relative(fs.realpathSync(allowed), resolved).split(path.sep).some(part => part.startsWith('.'))) throw new Error('私有数据只允许通过受控接口访问');
    return pathToFileURL(resolved).href;
}
module.exports = { resolveResource };
