const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { zipSync, unzipSync } = require('fflate');

function writeArchive(target, files, { executableShellScripts = false } = {}) {
    const entries = Object.entries(files);
    const archive = Object.fromEntries(entries.map(([name, bytes]) => [
        name,
        executableShellScripts && /\.(?:sh|command)$/.test(name)
            ? [bytes, { os: 3, attrs: (0o100755 << 16) >>> 0 }]
            : bytes
    ]));
    fs.writeFileSync(target, zipSync(archive, { level: 9, mtime: new Date(1980, 0, 1) }));
    const data = fs.readFileSync(target);
    const opened = unzipSync(data);
    if (Object.keys(opened).length !== entries.length ||
        entries.some(([name, bytes]) => !Object.hasOwn(opened, name) || !Buffer.from(opened[name]).equals(bytes))) {
        throw new Error('发行包回读不一致：' + path.basename(target));
    }
    return { filename: path.basename(target), bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') };
}

module.exports = { writeArchive };
