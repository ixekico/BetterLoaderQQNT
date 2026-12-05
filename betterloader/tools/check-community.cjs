// Offline verification. Only the files named in the lock are opened. Plugin
// entry points are read as bytes/text; this tool never imports third-party code.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { isBuiltin } = require('node:module');
const { unzipSync } = require('fflate');
const { PluginInstaller } = require('../src/core/installer.js');
const { LIMITS, receiptName, verifyEntrypoints } = require('../src/core/plugin-package.js');
const { readManifest, scanPlugins } = require('../src/core/manifest.js');
const { safeRelative, assertRealInside } = require('../src/core/paths.js');

const root = path.resolve(__dirname, '..');
const hash = data => createHash('sha256').update(data).digest('hex');

function review(files, manifest, available, declared) {
    const bare = new Set(), peers = new Set(), hooks = new Set(), warnings = [];
    const required = manifest.dependencies || [];
    for (const key of ['icon', 'thumb', 'thumbnail']) {
        if (typeof manifest[key] === 'string' && !Object.hasOwn(files, manifest[key].replace(/^(\.\/)+/, '')))
            warnings.push('清单图片未随包：' + key);
    }
    let npm = {};
    if (files['package.json']) {
        try {
            const pkg = JSON.parse(Buffer.from(files['package.json']).toString('utf8').replace(/^\uFEFF/, ''));
            npm = { ...pkg.dependencies, ...pkg.optionalDependencies, ...pkg.peerDependencies };
        } catch { warnings.push('无法读取包根的 package.json，未比对 npm 声明。'); }
    }
    for (const [phase, entry] of Object.entries(manifest.injects || {})) {
        if (!entry) continue;
        const text = Buffer.from(files[safeRelative(entry)]).toString('utf8').replace(/^[ \t]*\/\/.*$/gm, '');
        if (phase === 'main') {
            const unsupported = new Set(['onLogin', 'onSessionLogin', 'onHostEvent', 'onHostInvoke']);
            for (const [, member, declaration] of text.matchAll(/\b(?:module\.)?exports\.(\w+)\s*=(?!=)|\bexport\s+(?:async\s+)?(?:function|const|let|var)\s+(\w+)/g)) {
                const name = member || declaration;
                if (unsupported.has(name)) hooks.add(name);
            }
            for (const match of text.matchAll(/\b(?:module\.exports\s*=\s*|export\s*)\{([^{}]+)\}/g)) {
                for (const field of match[1].split(',')) {
                    const name = field.trim().split(/\s+as\s+/).at(-1).split(':')[0].trim();
                    if (unsupported.has(name)) hooks.add(name);
                }
            }
        }
        // Limited to literal specifiers in declared entries, never following
        // paths or evaluating templates. Bundle text may contain optional calls.
        for (const [, spec] of text.matchAll(/(?<![\w$.])(?:require\s*\(\s*|from\s+|import\s*(?:\(\s*)?)["']((?:@[\w.-]+\/)?[\w.-]+(?:\/[\w.-]+)*)["']/g)) {
            if (spec.startsWith('.') || isBuiltin(spec) || /^(?:electron|original-fs)(?:\/|$)/.test(spec)) continue;
            bare.add(spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]);
        }
        for (const match of text.matchAll(/\bLiteLoader\.plugins(?:\[\s*["']([\w-]+)["']\s*\]|\.([\w-]+))/g)) {
            const peer = match[1] || match[2];
            if (peer !== manifest.slug) peers.add(peer);
        }
    }
    const staticNpm = [...bare].sort().map(name => ({
        name, declared: Object.hasOwn(npm, name),
        bundledDirectory: Object.keys(files).some(n => n.startsWith('node_modules/' + name + '/'))
    }));
    return {
        declaredPlugins: declared,
        ...(required.some(dep => !declared.includes(dep)) ? {requiredPlugins:required} : {}),
        outsidePackSet: required.filter(dep => !available.has(dep)),
        unsupportedMainHookExports: [...hooks].sort(),
        entryPluginReferencesNotDeclared: [...peers].filter(x => !declared.includes(x)).sort(),
        literalNpmImports: staticNpm, warnings
    };
}

async function checkCommunity(lockFile = path.join(root, 'catalog/pack-locks.json'), packageDirectory = path.join(root, 'local-packages')) {
    const lock = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
    assert.equal(lock.schemaVersion, 1);
    const available = new Set(lock.packages.map(row => row.slug));
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-community-check-'));
    const results = [];
    try {
        for (const [i, row] of lock.packages.entries()) {
            const result = { repo: row.repo, slug: row.slug, version: row.version, archive: row.localFile, phases: [] };
            results.push(result);
            let phase = 'archive';
            try {
                const name = safeRelative(row.localFile);
                if (name !== row.localFile || name !== path.basename(name) || path.extname(name) !== '.zip') throw new Error('锁中的文件名必须是单个 .zip 文件名。');
                const file = assertRealInside(packageDirectory, path.join(packageDirectory, name));
                const stat = fs.lstatSync(file);
                assert.ok(stat.isFile() && stat.size <= LIMITS.archive && stat.size === row.packedBytes, 'ZIP 类型或大小与锁不符');
                const bytes = fs.readFileSync(file);
                result.sha256 = hash(bytes);
                assert.equal(result.sha256, row.packedSha256, 'ZIP SHA-256 与锁不符');
                result.phases.push(phase);
                const profile = path.join(scratch, String(i)), plugins = path.join(profile, 'plugins');
                const installer = new PluginInstaller({ plugins, data: path.join(profile, 'data'), state: path.join(profile, 'operations') });

                phase = 'stage';
                const staged = await installer.stage(file);
                assert.deepEqual(staged, { slug: row.slug, version: row.version, restartRequired: true });
                const pending = installer.read().pending[row.slug];
                assert.equal(pending.type, 'install'); assert.equal(pending.version, row.version);
                assert.equal(scanPlugins(plugins).found.length, 0);
                result.phases.push(phase);

                phase = 'applyPending';
                const applied = installer.applyPending();
                assert.deepEqual(applied.errors, [], '应用安装事务失败：' + JSON.stringify(applied.errors));
                assert.ok(!Object.hasOwn(applied.pending, row.slug));
                result.phases.push(phase);

                phase = 'readManifest';
                const directory = assertRealInside(plugins, path.join(plugins, row.slug));
                const manifest = readManifest(directory);
                assert.equal(manifest.slug, row.slug); assert.equal(manifest.version, row.version);
                result.phases.push(phase);

                phase = 'scan';
                const scan = scanPlugins(plugins);
                assert.deepEqual(scan.errors, []);
                assert.deepEqual(scan.found.map(x => x.manifest.slug), [row.slug]);
                assert.equal(scan.found[0].path, directory);
                result.phases.push(phase);

                phase = 'entryHashes';
                assert.equal(await verifyEntrypoints(directory, manifest), true, '没有通过入口侧车校验');
                const receipt = JSON.parse(fs.readFileSync(path.join(directory, receiptName), 'utf8'));
                assert.deepEqual(Object.keys(receipt.files).sort(), [...row.protected].sort());
                result.entrySha256 = receipt.files;
                result.phases.push(phase);

                phase = 'retainedFiles';
                const files = unzipSync(bytes);
                const retained = Object.keys(files).filter(n => !n.endsWith('/') && n !== receiptName).sort();
                assert.equal(retained.length, row.filesKept, '归档中的保留文件数与锁不符');
                const treeHash = createHash('sha256');
                for (const n of retained) {
                    const disk = fs.readFileSync(assertRealInside(directory, path.join(directory, safeRelative(n))));
                    if (!disk.equals(files[n])) throw new Error('安装后文件内容不同：' + n);
                    treeHash.update(n).update('\0').update(hash(disk)).update('\n');
                }
                result.filesCompared = retained.length; result.treeSha256 = treeHash.digest('hex');
                result.phases.push(phase);

                phase = 'metadataReview';
                const raw = JSON.parse(Buffer.from(files['manifest.json']).toString('utf8'));
                result.normalizedSingularAuthor = raw.author !== undefined && raw.authors === undefined;
                result.review = review(files, manifest, available, raw.dependencies || []);
                result.phases.push(phase); result.ok = true;
            } catch (error) {
                result.ok = false; result.failedPhase = phase;
                result.error = error.message.replaceAll(scratch, '<temporary-profile>');
            }
        }
    } finally {
        // The only deletion target is our own fresh mkdtemp directory.
        if (path.dirname(scratch) !== path.resolve(os.tmpdir()) || !path.basename(scratch).startsWith('bl-community-check-')) throw new Error('临时目录范围异常。');
        fs.rmSync(scratch, { recursive: true, force: true });
    }
    return {
        schemaVersion: 1, scope: 'offline-installer-fixture', pluginCodeExecuted: false,
        staticReviewScope: '入口内的字面量导入或插件引用是待复核线索；不解析打包器内部模块、不追踪动态导入。',
        total: results.length, passed: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok).length,
        filesCompared: results.reduce((n, r) => n + (r.filesCompared || 0), 0), results
    };
}

if (require.main === module) {
    checkCommunity().then(report => {
        const destination = path.join(root, 'verification', 'community.json');
        fs.mkdirSync(path.dirname(destination), { recursive: true });
        fs.writeFileSync(destination, JSON.stringify(report, null, 2) + '\n');
        const saved = JSON.parse(fs.readFileSync(destination, 'utf8'));
        console.log(`Community: ${saved.passed}/${saved.total}; ${saved.filesCompared} retained files compared; ${destination}`);
        if (saved.failed) {
            for (const item of saved.results.filter(r => !r.ok)) console.error(item.slug + ' [' + item.failedPhase + '] ' + item.error);
            process.exitCode = 1;
        }
    }).catch(error => { console.error(error.message); process.exitCode = 1; });
}
module.exports = { checkCommunity };
