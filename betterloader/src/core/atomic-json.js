const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

function atomicWrite(file, value) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = `${file}.${randomUUID()}.tmp`;
    let fd;
    try {
        fd = fs.openSync(temp, 'wx', 0o600);
        fs.writeFileSync(fd, JSON.stringify(value, null, 2));
        fs.fsyncSync(fd);
        fs.closeSync(fd); fd = undefined;
        fs.renameSync(temp, file);
    } finally {
        if (fd !== undefined) fs.closeSync(fd);
        if (fs.existsSync(temp)) fs.unlinkSync(temp);
    }
}

async function atomicWriteAsync(file, value) {
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    const temp = `${file}.${randomUUID()}.tmp`;
    let handle;
    try {
        handle = await fs.promises.open(temp, 'wx', 0o600);
        await handle.writeFile(JSON.stringify(value, null, 2));
        await handle.sync();
        await handle.close();
        handle = undefined;
        await fs.promises.rename(temp, file);
    } finally {
        if (handle) await handle.close();
        await fs.promises.rm(temp, { force: true });
    }
}
module.exports = { atomicWrite, atomicWriteAsync };
