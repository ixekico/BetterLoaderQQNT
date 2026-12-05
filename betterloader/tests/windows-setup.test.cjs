const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { withInstallers } = require('../tools/setup/package.cjs');

function kit(version) {
    return withInstallers({
        'package.json': Buffer.from(JSON.stringify({ name: 'betterloader-qqnt', version, main: 'src/main.js' })),
        'src/main.js': Buffer.from('module.exports = {};')
    }, version);
}
function readAsar(file) {
    const bytes = fs.readFileSync(file);
    const tree = JSON.parse(bytes.subarray(16, 16 + bytes.readUInt32LE(12)));
    const base = 8 + bytes.readUInt32LE(4);
    const files = Object.fromEntries(Object.entries(tree.files).map(([name, entry]) => {
        const start = base + Number(entry.offset);
        return [name, bytes.subarray(start, start + entry.size).toString()];
    }));
    return { bytes, files, pkg: JSON.parse(files['package.json']) };
}
test('host entry loads the framework only in QQ and delegates QQEX to the original launcher', () => {
    const vm = require('node:vm');
    const source = fs.readFileSync(path.join(__dirname, '../tools/setup/host-entry.cjs.in'), 'utf8');
    for (const name of ['QQ.exe', 'QQEX.exe']) {
        const loaded = [], appPaths = [];
        const env = {};
        vm.runInNewContext(source, {
            process: { execPath: path.join('D:/QQ', name), resourcesPath: 'D:/QQ/resources', env },
            require(id) {
                if (id === 'node:path') return path;
                if (id === 'electron') return { app: { setAppPath: value => appPaths.push(value) } };
                if (id === './package.json') return { betterloaderHost: { framework: 'framework/src/main.js', profile: 'old-profile' } };
                loaded.push(id);
            }
        });
        assert.deepEqual(appPaths, [path.join('D:/QQ/resources', 'app')]);
        assert.deepEqual(loaded, [name === 'QQ.exe' ? 'framework/src/main.js' : path.join('D:/QQ/resources', 'app/application.asar/app_launcher/index.js')]);
        assert.equal(env.LITELOADERQQNT_PROFILE, name === 'QQ.exe' ? 'old-profile' : undefined);
    }
});
test('Windows release pins the payload and embeds the canonical ASAR entry', () => {
    const bytes = kit('1.0.0');
    const hash = data => createHash('sha256').update(data).digest('hex');
    assert.deepEqual(bytes, kit('1.0.0'));
    assert.match(bytes['Install.ps1'].toString(), new RegExp(hash(bytes['setup-files.json'])));
    assert.equal(bytes['Install.ps1'].readUIntBE(0, 3), 0xefbbbf);
    assert.match(bytes['Install.cmd'].toString(), /-File "%~dp0Install.ps1" -Action Menu\r\n/);
    for (const [name, sum] of Object.entries(JSON.parse(bytes['setup-files.json']).files)) assert.equal(hash(bytes[name]), sum);
});
test('ASAR installer restores the QQ main, preserves plugins, updates atomically and removes its own entry', { skip: process.platform !== 'win32' }, t => {
    const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'betterloader-asar-test-')));
    t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
    const write = (file, bytes) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, bytes); };
    function unpack(version) {
        const dir = path.join(tmp, version);
        for (const [name, bytes] of Object.entries(kit(version))) write(path.join(dir, name), bytes);
        return path.join(dir, 'Install.ps1');
    }
    const one = unpack('1.0.0'), two = unpack('2.0.0');
    const qq = path.join(tmp, 'QQ'), dest = path.join(tmp, '框架 & 目录'), profile = path.join(tmp, '原插件');
    write(path.join(qq, 'QQ.exe'), 'fixture-dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX\x01\x0810110001-tail');
    write(path.join(qq, 'versions/config.json'), '{"curVersion":"9.9.23-42086"}');
    const resources = path.join(qq, 'versions/9.9.23-42086/resources');
    const pkgPath = path.join(resources, 'app/package.json');
    const original = Buffer.from('{\r\n  "name":"qq-chat","version":"9.9.23-42086","main":"./application.asar/app_launcher/index.js"\r\n}\r\n');
    write(pkgPath, original);
    write(path.join(resources, 'app/application.asar'), 'vendor archive');
    const asar = path.join(resources, 'app.asar');
    const plugin = path.join(profile, 'plugins/example/manifest.json'), data = path.join(profile, 'data/example/config.json');
    write(plugin, '{"keep":true}'); write(data, '{"keep":true}');
    function run(script, action, success = true, extra = []) {
        const exe = path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
        const result = spawnSync(exe, ['-NoProfile', '-NonInteractive', '-File', script, '-Action', action,
            '-QQPath', qq, '-Destination', dest, '-Profile', profile, ...extra], { encoding: 'utf8', timeout: 30000, windowsHide: true });
        assert.ifError(result.error);
        assert.equal(result.status, success ? 0 : 1, result.stdout + result.stderr);
    }
    run(one, 'Install');
    const first = readAsar(asar);
    assert.deepEqual(fs.readFileSync(pkgPath), original);
    assert.equal(first.pkg.main, 'index.cjs');
    assert.equal(first.pkg.betterloaderHost.profile, profile);
    assert.equal(first.files['index.cjs'], fs.readFileSync(path.join(__dirname, '../tools/setup/host-entry.cjs.in'), 'utf8'));
    run(one, 'Install');
    assert.deepEqual(fs.readFileSync(asar), first.bytes);
    run(two, 'Install');
    const second = readAsar(asar);
    assert.notDeepEqual(second.bytes, first.bytes);
    run(two, 'Check');
    const frame = second.pkg.betterloaderHost.framework;
    assert.equal(fs.readFileSync(frame, 'utf8'), 'module.exports = {};');
    run(two, 'Rollback');
    assert.deepEqual(fs.readFileSync(asar), first.bytes);
    run(one, 'Uninstall');
    assert.ok(!fs.existsSync(asar));
    assert.deepEqual(fs.readFileSync(pkgPath), original);
    assert.equal(fs.readFileSync(plugin, 'utf8'), '{"keep":true}');
    assert.equal(fs.readFileSync(data, 'utf8'), '{"keep":true}');
    assert.equal(fs.readFileSync(path.join(resources, 'app/application.asar'), 'utf8'), 'vendor archive');
    const old = original.toString().replace('./application.asar/app_launcher/index.js', './app_launcher/LiteLoader.js');
    fs.writeFileSync(pkgPath, old);
    run(one, 'Install');
    assert.deepEqual(fs.readFileSync(pkgPath), original);
    run(one, 'Uninstall');
    write(asar, 'some other archive');
    run(one, 'Install', false);
    assert.equal(fs.readFileSync(asar, 'utf8'), 'some other archive');
    fs.unlinkSync(asar);
    fs.writeFileSync(path.join(path.dirname(two), 'src/main.js'), 'corrupt download');
    run(two, 'Install', false);
    assert.ok(!fs.existsSync(asar));
    assert.deepEqual(fs.readFileSync(pkgPath), original);
});
