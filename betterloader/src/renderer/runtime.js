import '../common/runtime.js';
const EventRuntime = globalThis[Symbol.for('BetterLoader.EventRuntime')];
delete globalThis[Symbol.for('BetterLoader.EventRuntime')];
export const Runtime = new EventRuntime();
window.addEventListener('unload', () => Runtime.disposeAll(), { once: true });
