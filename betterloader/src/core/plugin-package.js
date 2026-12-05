const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { Transform } = require('node:stream');
const { assertRealInside, safeRelative, isInside } = require('./paths.js');
const { readManifest } = require('./manifest.js');

const receiptName = 'betterloader-integrity.json';
const LIMITS = { archive: 64 * 1024 * 1024, unpacked: 256 * 1024 * 1024, entries: 10000 };

function protectedFiles(manifest) {
    return new Set(['manifest.json', ...Object.values(manifest.injects || {}).filter(Boolean).map(safeRelative)]);
}

function createReceipt(manifest, files) {
    const digests = Object.fromEntries([...protectedFiles(manifest)].map(name =>
        [name, createHash('sha256').update(files[name]).digest('hex')]));
    return { version: 1, algorithm: 'sha256', files: digests };
}

// An optional package self-check, not an author signature. Only the manifest
// and the entrypoints it names are covered. No work is done during discovery.
async function verifyEntrypoints(directory, manifest) {
    const sidecar = path.join(directory, receiptName);
    const stat = fs.lstatSync(sidecar, { throwIfNoEntry: false });
    if (!stat) return false;
    if (!stat.isFile() || stat.size > 16 * 1024) throw new Error('入口校验清单必须是 16 KiB 以内的普通文件');
    const index = JSON.parse(fs.readFileSync(sidecar, 'utf8'));
    if (index?.version !== 1 || index.algorithm !== 'sha256' || !index.files || typeof index.files !== 'object' || Array.isArray(index.files)) throw new Error('入口校验清单格式无效');
    const expected = protectedFiles(manifest);
    const entries = Object.entries(index.files);
    if (entries.length !== expected.size || entries.some(([name, hash]) => !expected.has(name) || typeof hash !== 'string' || !/^[0-9a-f]{64}$/i.test(hash))) throw new Error('校验清单须逐项列出 manifest.json 与全部入口的 SHA-256');
    let total = 0;
    for (const [name, expectedHash] of entries) {
        const target = assertRealInside(directory, path.join(directory, name));
        if (!fs.lstatSync(target).isFile()) throw new Error(`校验目标不是普通文件：${name}`);
        const hash = createHash('sha256');
        for await (const chunk of fs.createReadStream(target)) {
            total += chunk.length;
            if (total > LIMITS.unpacked) throw new Error('校验目标超过 256 MiB');
            hash.update(chunk);
        }
        if (hash.digest('hex') !== expectedHash.toLowerCase()) throw new Error(`入口 SHA-256 不匹配：${name}`);
    }
    return true;
}
function extractZip(file, root, budget) {
    if (fs.statSync(file).size > LIMITS.archive) throw new Error('插件包超过 64 MiB');
    const yauzl = require('yauzl'); // Only loaded when the user installs a ZIP.
    return new Promise((resolve, reject) => {
        yauzl.open(file, { lazyEntries: true, strictFileNames: true, validateEntrySizes: true }, (error, zip) => {
            if (error) return reject(error);
            let failed = false;
            const names = new Set();
            const fail = error => { if (!failed) { failed = true; zip.close(); reject(error); } };
            zip.on('error', fail); zip.on('end', () => { if (!failed) resolve(); });
            zip.on('entry', entry => {
                if (failed) return;
                try {
                    if (++budget.entries > LIMITS.entries) throw new Error('安装包文件总数超限');
                    const name = safeRelative(entry.fileName);
                    const key = name.replace(/\/$/, '').toLowerCase();
                    if (names.has(key)) throw new Error('压缩包存在重复路径');
                    names.add(key);
                    const mode = (entry.externalFileAttributes >>> 16) & 0xf000;
                    if (mode === 0xa000 || (mode && mode !== 0x8000 && mode !== 0x4000)) throw new Error('压缩包不允许特殊文件');
                    if (entry.generalPurposeBitFlag & 1) throw new Error('不支持加密压缩包');
                    budget.bytes += entry.uncompressedSize;
                    if (budget.bytes > LIMITS.unpacked) throw new Error('解压后超过 256 MiB');
                    const target = assertRealInside(root, path.join(root, name));
                    if (name.endsWith('/')) { fs.mkdirSync(target, { recursive: true }); zip.readEntry(); return; }
                    fs.mkdirSync(path.dirname(target), { recursive: true });
                    zip.openReadStream(entry, (error, stream) => {
                        if (error) return fail(error);
                        let actual = 0;
                        const guard = new Transform({ transform(chunk, encoding, done) { actual += chunk.length; done(actual > entry.uncompressedSize ? new Error('解压大小不符') : null, chunk); } });
                        pipeline(stream, guard, fs.createWriteStream(target, { flags: 'wx' })).then(() => { if (!failed) zip.readEntry(); }, fail);
                    });
                } catch (error) { fail(error); }
            });
            zip.readEntry();
        });
    });
}
async function unpackPlugin(file, stage, budget = { entries: 0, bytes: 0 }) {
    if (path.extname(file).toLowerCase() === '.zip') await extractZip(file, stage, budget);
    else if (path.basename(file).toLowerCase() === 'manifest.json') {
        const source = path.dirname(file);
        if (isInside(source, stage)) throw new Error('不能把包含安装暂存目录的目录作为插件安装');
        readManifest(source);
        let count = 0, bytes = 0;
        await fs.promises.cp(source, stage, { recursive: true, dereference: false, filter(source) {
            if (['node_modules', '.git'].includes(path.basename(source))) return false;
            const stat = fs.lstatSync(source);
            if (!stat.isDirectory() && !stat.isFile()) throw new Error('本地插件包含链接或特殊文件');
            if (++count > LIMITS.entries || (stat.isFile() && (bytes += stat.size) > LIMITS.unpacked)) throw new Error('本地插件超过文件数量或大小限制');
            return true;
        } });
    } else throw new Error('请选择 ZIP 或 manifest.json');
    let payload = stage;
    if (!fs.existsSync(path.join(payload, 'manifest.json'))) {
        const children = fs.readdirSync(stage, { withFileTypes: true });
        if (children.length !== 1 || !children[0].isDirectory()) throw new Error('压缩包根目录没有唯一的 manifest.json');
        payload = path.join(stage, children[0].name);
    }
    const manifest = readManifest(payload);
    await verifyEntrypoints(payload, manifest);
    return { payload, manifest };
}

module.exports = { unpackPlugin, verifyEntrypoints, createReceipt, receiptName, LIMITS };
