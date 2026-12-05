const { EventRuntime } = require('../common/runtime.js');
exports.Runtime = new EventRuntime();
window.addEventListener('unload', () => exports.Runtime.disposeAll(), { once: true });
