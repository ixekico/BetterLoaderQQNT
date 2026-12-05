const path = require('node:path');
const { fileURLToPath } = require('node:url');
const { isInside } = require('../core/paths.js');
const trusted = new WeakSet();
function isTrusted(event) {
    if (!event?.sender || !trusted.has(event.sender)) return false;
    const frame = event.senderFrame; const main = event.sender.mainFrame;
    if (!frame || !main) return false;
    if (frame !== main && !(Number.isInteger(frame.routingId) && Number.isInteger(frame.processId) && frame.routingId === main.routingId && frame.processId === main.processId)) return false;
    const address = frame?.url || event.sender.getURL?.() || '';
    try {
        const url = new URL(address);
        if (url.protocol === 'app:' && url.hostname === '.' && !url.username && !url.password && !url.port) return true;
        if (url.protocol !== 'file:') return false;
        const file = fileURLToPath(url);
        const roots = process.resourcesPath ? [path.join(process.resourcesPath, 'app')] : [];
        for (const plugin of Object.values(globalThis.LiteLoader?.plugins || {})) if (!plugin.disabled && !plugin.incompatible) roots.push(plugin.path.plugin);
        return roots.some(root => isInside(root, file));
    } catch { return false; }
}
function attachWindow(window) {
    const contents = window.webContents;
    if (trusted.has(contents)) return;
    trusted.add(contents);
    contents.once('destroyed', () => trusted.delete(contents));
}
module.exports = { attachWindow, isTrusted };
