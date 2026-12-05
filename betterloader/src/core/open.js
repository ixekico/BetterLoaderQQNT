const fs = require('node:fs');
const path = require('node:path');
const formats = new Set(['txt', 'md', 'json', 'log', 'pdf', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'avif', 'tif', 'tiff', 'heic', 'mp3', 'aac', 'wav', 'flac', 'm4a', 'ogg', 'opus', 'mp4', 'mov', 'webm', 'mkv', 'avi']);
function webURL(value) {
    if (typeof value !== 'string' || value.length > 8192) throw new Error('链接无效');
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('只允许普通 HTTP/HTTPS 网页链接');
    return url.href;
}
function localPath(value, { directory = true } = {}) {
    if (typeof value !== 'string' || !path.isAbsolute(value) || /[\x00-\x1f]/.test(value) || /^[/\\]{2}/.test(value)) throw new Error('需要有效的本地绝对路径');
    if (process.platform === 'win32' && value.slice(path.parse(value).root.length).includes(':')) throw new Error('不允许 NTFS 数据流路径');
    const result = fs.realpathSync(value);
    const stat = fs.statSync(result);
    const extension = path.extname(result).toLowerCase().slice(1);
    if (stat.isDirectory() && directory && !/\.(?:app|workflow|bundle)$/i.test(result)) return result;
    if (!stat.isFile() || !formats.has(extension) || /[. ]$/.test(value) || (process.platform !== 'win32' && (stat.mode & 0o111) !== 0)) throw new Error('仅打开目录、文档和常用媒体文件');
    return result;
}
module.exports = { webURL, localPath };
