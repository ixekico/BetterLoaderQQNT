const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const digest = bytes => createHash('sha256').update(bytes).digest('hex');

exports.withInstallers = function withInstallers(payload, version) {
    const read = file => fs.readFileSync(path.join(__dirname, file));
    const files = { ...payload, 'tools/native_posix.py': read('native_posix.py') };
    const hashes = Object.fromEntries(Object.keys(files).sort().map(name => [name, digest(files[name])]));
    const inventory = Buffer.from(JSON.stringify({ format: 1, version, files: hashes }, null, 2) + '\n');
    const pin = digest(inventory);
    const shell = Buffer.from(read('Install.sh').toString('utf8').replaceAll('\r\n', '\n'));
    // Windows PowerShell 5.1 needs a BOM for Chinese text, and cmd.exe expects CRLF.
    const script = read('Install.ps1').toString('utf8')
        .replace('@INVENTORY_SHA256@', pin)
        .replace('@HOST_ENTRY_BASE64@', read('host-entry.cjs.in').toString('base64'));
    return {
        ...files,
        'setup-files.json': inventory,
        'Install.ps1': Buffer.from('\uFEFF' + script),
        'Install.cmd': Buffer.from(read('Install.cmd').toString('ascii').replace(/\r?\n/g, '\r\n')),
        'Install.sh': shell,
        'Install.command': shell,
        'tools/install_posix.py': Buffer.from(read('install_posix.py').toString('utf8').replace('@INVENTORY_SHA256@', pin))
    };
};
