const { BrowserWindow } = require('electron');
LiteLoader.api.ipc.handle('LiteLoaderQQNT-Esc-Shortcut-Key', { hide(event) {
    const window = BrowserWindow.fromWebContents(event.sender); if (!window || window.isDestroyed()) return false; window.hide(); return true;
} });
