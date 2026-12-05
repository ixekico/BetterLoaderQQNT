// External hosts enter through a symlink. Resolve it even with --preserve-symlinks.
const fs = require('node:fs');
const path = require('node:path');
const runtime = path.resolve(path.dirname(fs.realpathSync(__filename)), '../..');
const release = path.dirname(runtime);
const { profile, hostMain } = require(path.join(release, 'install.json'));
if (hostMain) globalThis[Symbol.for('BetterLoader.host.main')] = hostMain;
if (!process.env.LITELOADERQQNT_PROFILE && (profile || !globalThis.qwqnt)) {
    process.env.LITELOADERQQNT_PROFILE = profile || path.resolve(release, '../../..');
}
module.exports = require(path.join(runtime, 'src/main.js'));
