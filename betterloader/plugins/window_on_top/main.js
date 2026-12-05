const { BrowserWindow } = require('electron');

function senderWindow(event) {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (!window || window.isDestroyed()) throw new Error('窗口已关闭。');
    return window;
}
LiteLoader.api.ipc.handle('window_on_top', {
    get: event => senderWindow(event).isAlwaysOnTop(),
    toggle(event) {
        const window = senderWindow(event);
        const next = !window.isAlwaysOnTop();
        window.setAlwaysOnTop(next);
        if (window.isAlwaysOnTop() !== next) throw new Error('当前窗口管理器未应用置顶请求。');
        return next;
    }
});
