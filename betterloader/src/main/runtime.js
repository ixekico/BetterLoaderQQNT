const { EventRuntime } = require('../common/runtime.js');
exports.Runtime = new EventRuntime((error, context) => {
    if (globalThis.LiteLoader?.api?.diagnostics) LiteLoader.api.diagnostics.report(error, `${context.slug}:${context.hook}`);
    else console.error('[BetterLoader]', context, error.message);
});
