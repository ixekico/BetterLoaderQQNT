const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { execFile, spawnSync } = require('node:child_process');
const { promisify } = require('node:util');
const { withInstallers } = require('../tools/setup/package.cjs');

function payload(version) {
    return withInstallers({
        'package.json': Buffer.from(JSON.stringify({ name: 'betterloader-qqnt', version, main: 'src/main.js' })),
        'src/main/external.cjs': fs.readFileSync(path.join(__dirname, '../src/main/external.cjs')),
        'src/main.js': Buffer.from("module.exports = { version: require('../package.json').version, profile: process.env.LITELOADERQQNT_PROFILE || null, hostMain: globalThis[Symbol.for('BetterLoader.host.main')] };")
    }, version);
}

test('one offline distribution supplies both POSIX launchers and pins the shared inventory', () => {
    const kit = payload('1.0.0');
    assert.deepEqual(kit['Install.sh'], kit['Install.command']);
    assert.match(kit['Install.sh'].toString(), /^#!\/bin\/sh\n/);
    assert.ok(!kit['Install.sh'].includes(13));
    const hash = createHash('sha256').update(kit['setup-files.json']).digest('hex');
    assert.ok(kit['tools/install_posix.py'].includes(hash));
    assert.ok(kit['Install.ps1'].includes(hash));
});

const posix = ['linux', 'darwin'].includes(process.platform);
function fixture(t) {
    const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bl-unix-')));
    t.after(() => fs.rmSync(base, { recursive: true, force: true }));
    const home = path.join(base, '用户 space #%');
    fs.mkdirSync(home);
    const env = { ...process.env, HOME: home, XDG_DATA_HOME: path.join(home, '.local/share'), XDG_CONFIG_HOME: path.join(home, '.config') };
    delete env.LITELOADERQQNT_PROFILE;
    function unpack(version) {
        const dir = path.join(base, 'kit-' + version);
        for (const [name, data] of Object.entries(payload(version))) {
            const dest = path.join(dir, name);
            fs.mkdirSync(path.dirname(dest), { recursive: true });
            fs.writeFileSync(dest, data, { mode: name === 'Install.command' ? 0o755 : 0o644 });
        }
        return dir;
    }
    function run(kit, args, ok = true, launcher = 'Install.sh') {
        const file = path.join(kit, launcher);
        const result = launcher === 'Install.command'
            ? spawnSync(file, args, { cwd: home, env, encoding: 'utf8', timeout: 15000 })
            : spawnSync('/bin/sh', [file, ...args], { cwd: home, env, encoding: 'utf8', timeout: 15000 });
        assert.ifError(result.error);
        assert.equal(result.status, ok ? 0 : 1, [result.stdout, result.stderr].join('\n'));
        return result;
    }
    function load(target, extraEnv, prelude = '') {
        const r = spawnSync(process.execPath, ['--preserve-symlinks', '-e', prelude + 'console.log(JSON.stringify(require(process.argv[1])));', target],
            { env: { ...env, ...extraEnv }, encoding: 'utf8' });
        assert.equal(r.status, 0, r.stderr);
        return JSON.parse(r.stdout);
    }
    return { base, home, env, unpack, run, load };
}

test('external LiteLoader migrates in place, retains data, repairs and rolls back both entry styles', { skip: !posix }, t => {
    const { home, unpack, run, load } = fixture(t);
    const kit1 = unpack('1.0.0'), kit2 = unpack('2.0.0');
    const loader = process.platform === 'darwin' ? path.join(home, 'Library/Containers/com.tencent.qq/Data/Documents/LiteLoaderQQNT')
        : path.join(home, '.local/share/LiteLoaderQQNT');
    const entry = path.join(loader, 'src/main.js'), pkg = path.join(loader, 'package.json');
    const legacy = Buffer.from('module.exports = {version:"old"};\r\n');
    fs.mkdirSync(path.dirname(entry), { recursive: true });
    fs.writeFileSync(entry, legacy, { mode: 0o640 });
    const oldPkg = '{"name":"liteloader-qqnt","main":"./src/main.js","version":"1.4.1","extra":1}\n';
    fs.writeFileSync(pkg, oldPkg);
    fs.mkdirSync(path.join(loader, 'plugins'));
    const config = path.join(loader, 'plugins', 'keep');
    fs.writeFileSync(config, 'unchanged');
    run(kit1, []);
    const first = fs.readlinkSync(entry);
    assert.deepEqual(load(loader), { version: '1.0.0', profile: loader });
    assert.deepEqual(load(entry), { version: '1.0.0', profile: loader });
    run(kit1, ['install']); run(kit1, ['check']);
    assert.equal(fs.readlinkSync(entry), first);
    const profile = path.join(home, '另一个 profile');
    run(kit2, ['install', '--profile', profile]);
    const second = fs.readlinkSync(entry);
    assert.notEqual(second, first);
    assert.deepEqual(load(loader), { version: '2.0.0', profile });
    assert.equal(load(entry, { LITELOADERQQNT_PROFILE: home }).profile, home);
    fs.writeFileSync(path.resolve(path.dirname(fs.realpathSync(entry)), '../main.js'), 'broken');
    run(kit2, ['check'], false);
    run(kit2, []); run(kit2, ['check']);
    assert.deepEqual(load(entry), { version: '2.0.0', profile });
    run(kit2, ['rollback']);
    assert.equal(fs.readlinkSync(entry), first);
    assert.deepEqual(load(loader), { version: '1.0.0', profile: loader });
    run(kit2, ['uninstall']);
    assert.deepEqual(fs.readFileSync(entry), legacy);
    assert.equal(fs.statSync(entry).mode & 0o777, 0o640);
    assert.equal(fs.readFileSync(pkg, 'utf8'), oldPkg);
    assert.equal(fs.readFileSync(config, 'utf8'), 'unchanged');
});

test('QwQNT plugin registration loads from its declared entry and unregisters without touching siblings', { skip: !posix }, t => {
    const { home, unpack, run, load } = fixture(t);
    const kit = unpack('1.0.0'), plugins = path.join(home, 'qwqnt-storage/plugins');
    const other = path.join(plugins, 'other/package.json');
    fs.mkdirSync(path.dirname(other), { recursive: true });
    fs.writeFileSync(other, '{}');
    const args = ['--qwqnt-plugins', plugins], root = path.join(plugins, 'betterloader-qqnt');
    run(kit, ['install', ...args], true, 'Install.command');
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json')));
    const entry = path.join(root, pkg.qwqnt.inject.main);
    assert.deepEqual(load(entry, {}, 'globalThis.qwqnt = {};'), { version: '1.0.0', profile: null });
    fs.mkdirSync(path.join(root, 'data'));
    fs.writeFileSync(path.join(root, 'data/preserved'), 'preferences');
    run(kit, ['check', ...args]);
    run(kit, ['uninstall', ...args]);
    assert.ok(!fs.existsSync(path.join(root, 'package.json')) && !fs.existsSync(entry));
    assert.equal(fs.readFileSync(other, 'utf8'), '{}');
    run(kit, ['install', ...args]);
    assert.equal(load(root).version, '1.0.0');
    assert.equal(fs.readFileSync(path.join(root, 'data/preserved'), 'utf8'), 'preferences');
});

test('discovery distinguishes macOS container, Linux XDG and custom external loader packages', { skip: !posix }, t => {
    const { home, env, unpack } = fixture(t);
    const kit = unpack('1.0.0');
    const mac = path.join(home, 'Library/Containers/com.tencent.qq/Data/Documents/LiteLoaderQQNT');
    const linux = path.join(env.XDG_DATA_HOME, 'BetterLoaderQQNT');
    for (const [dir, name] of [[mac, 'liteloader-qqnt'], [linux, 'betterloader-qqnt']]) {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, main: './src/main.js' }));
    }
    const probe = "import json,runpy,sys;from pathlib import Path;find=runpy.run_path(sys.argv[1])['loader_candidates'];print(json.dumps([[str(p) for p in find(os,Path.home())] for os in ('linux','darwin')]))";
    const result = spawnSync('python3', ['-I', '-c', probe, path.join(kit, 'tools/install_posix.py')], { env, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), [[linux], [mac]]);
});

test('two simultaneous installs register the same verified release once', { skip: !posix }, async t => {
    const { home, env, unpack, run } = fixture(t);
    const kit = unpack('1.0.0'), plugins = path.join(home, 'plugins');
    fs.mkdirSync(plugins);
    const args = [path.join(kit, 'Install.sh'), '--qwqnt-plugins', plugins];
    const exec = promisify(execFile);
    await Promise.all([exec('/bin/sh', args, { env }), exec('/bin/sh', args, { env })]);
    run(kit, ['check', '--qwqnt-plugins', plugins]);
    assert.equal(fs.readdirSync(path.join(plugins, 'betterloader-qqnt/.betterloader-setup/releases')).length, 1);
});

test('native checks reject foreign applications and report absent installations without modifying either directory', { skip: !posix }, t => {
    const { base, home, unpack, run } = fixture(t);
    const kit = unpack('1.0.0'), mac = process.platform === 'darwin';
    const qq = path.join(base, mac ? 'QQ.app' : 'QQ'), app = path.join(qq, mac ? 'Contents/Resources/app' : 'resources/app');
    const destination = path.join(home, 'not-created');
    fs.mkdirSync(app, { recursive: true });
    if (mac) fs.writeFileSync(path.join(qq, 'Contents/Info.plist'),
        '<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>com.tencent.qq</string><key>CFBundleExecutable</key><string>QQ</string></dict></plist>');
    fs.writeFileSync(path.join(app, 'application.asar'), 'fixture');
    for (const [name, productName, author] of [['other', 'QQ', 'Tencent'], ['qq-chat', 'Other', 'Tencent'], ['qq-chat', 'QQ', 'Other']]) {
        const pkg = JSON.stringify({ name, productName, author, version: '1', main: 'main.js' });
        fs.writeFileSync(path.join(app, 'package.json'), pkg);
        for (const action of ['install', 'check', 'uninstall', 'rollback']) {
            const r = run(kit, [action, '--qq-path', qq, '--destination', destination], false);
            assert.match(r.stderr, /腾讯 QQ/);
            assert.equal(fs.readFileSync(path.join(app, 'package.json'), 'utf8'), pkg);
            assert.ok(!fs.existsSync(destination));
        }
    }
    fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ name: 'qq-chat', productName: 'QQ', author: {name: 'Tencent'}, version: '1', main: 'main.js' }));
    assert.match(run(kit, ['check', '--qq-path', qq, '--destination', destination], false).stderr, /未接入/);
    run(kit, ['uninstall', '--qq-path', qq, '--destination', destination]);
    assert.ok(!fs.existsSync(destination));
    assert.deepEqual(fs.readdirSync(app).sort(), ['application.asar', 'package.json']);
});

test('private recovery vault binds originals and rejects untrusted backups', { skip: !posix }, () => {
    const result = spawnSync('python3', ['-I', '-B', path.join(__dirname, 'native_recovery.py')], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('Linux installation restores exact QQ bytes while preserving plugin data', { skip: process.platform !== 'linux' }, t => {
    const { base, home, unpack, run, load } = fixture(t);
    const kit1 = unpack('1.0.0'), kit2 = unpack('2.0.0');
    const qq = path.join(base, '原版 QQ');
    const app = path.join(qq, 'resources/app'), packageFile = path.join(app, 'package.json');
    fs.mkdirSync(app, { recursive: true });
    const original = Buffer.from('{\r\n"name":"qq-chat","productName":"QQ","author":{"name":"Tencent"},"version":"9.9.23","main":"./application.asar/app_launcher/index.js","custom":"保留"\r\n}\r\n');
    fs.writeFileSync(packageFile, original, { mode: 0o644 });
    fs.writeFileSync(path.join(app, 'application.asar'), 'original QQ payload');
    const root = path.join(home, 'BetterLoader'), profile = path.join(home, 'existing profile');
    fs.mkdirSync(path.join(profile, 'plugins'), { recursive: true });
    fs.mkdirSync(path.join(profile, 'data'));
    fs.writeFileSync(path.join(profile, 'plugins/keep'), 'plugin bytes');
    fs.writeFileSync(path.join(profile, 'data/keep'), 'configuration bytes');
    const args = ['--qq-path', qq, '--destination', root, '--profile', profile];
    run(kit1, ['install', ...args]);
    const first = fs.readFileSync(packageFile);
    const pkg = JSON.parse(first);
    assert.deepEqual(load(path.join(app, pkg.main)), { version: '1.0.0', profile, hostMain: './application.asar/app_launcher/index.js' });
    run(kit1, ['install', ...args]);
    assert.deepEqual(fs.readFileSync(packageFile), first);
    run(kit1, ['check', '--qq-path', qq]);
    run(kit2, ['install', '--qq-path', qq]);
    assert.equal(load(path.join(app, JSON.parse(fs.readFileSync(packageFile)).main)).version, '2.0.0');
    const nativeMain = JSON.parse(fs.readFileSync(packageFile)).main;
    const release = path.basename(nativeMain, '.cjs');
    fs.writeFileSync(path.join(root, '.betterloader-setup/releases', release, 'framework/src/main.js'), 'corrupt runtime');
    run(kit2, ['check', '--qq-path', qq], false);
    run(kit2, ['install', '--qq-path', qq]);
    assert.equal(load(path.join(app, JSON.parse(fs.readFileSync(packageFile)).main)).version, '2.0.0');
    run(kit2, ['rollback', '--qq-path', qq]);
    assert.deepEqual(fs.readFileSync(packageFile), first);
    run(kit1, ['uninstall', '--qq-path', qq]);
    assert.deepEqual(fs.readFileSync(packageFile), original);
    assert.equal(fs.statSync(packageFile).mode & 0o777, 0o644);
    assert.deepEqual(fs.readdirSync(app).sort(), ['application.asar', 'package.json']);
    assert.equal(fs.readFileSync(path.join(profile, 'plugins/keep'), 'utf8'), 'plugin bytes');
    assert.equal(fs.readFileSync(path.join(profile, 'data/keep'), 'utf8'), 'configuration bytes');
    run(kit2, ['install', ...args]);
    const current = fs.readFileSync(packageFile);
    fs.writeFileSync(path.join(kit1, 'src/main.js'), 'invalid download');
    run(kit1, ['install', ...args], false);
    assert.deepEqual(fs.readFileSync(packageFile), current);
    run(kit2, ['uninstall', '--qq-path', qq]);
});

test('simultaneous Linux installs and permission failures keep the QQ entry consistent', { skip: process.platform !== 'linux' }, async t => {
    const { base, home, env, unpack, run } = fixture(t);
    const kit = unpack('1.0.0'), qq = path.join(base, 'QQ'), root = path.join(home, 'framework');
    const app = path.join(qq, 'resources/app');
    fs.mkdirSync(app, { recursive: true });
    const original = '{"name":"qq-chat","productName":"QQ","author":{"name":"Tencent"},"version":"9.9","main":"./application.asar/app_launcher/index.js"}';
    fs.writeFileSync(path.join(app, 'package.json'), original);
    fs.writeFileSync(path.join(app, 'application.asar'), 'untouched');
    const args = [path.join(kit, 'Install.sh'), '--qq-path', qq, '--destination', root];
    const exec = promisify(execFile);
    await Promise.all([exec('/bin/sh', args, { env }), exec('/bin/sh', args, { env })]);
    assert.equal(fs.readdirSync(path.join(root, '.betterloader-setup/releases')).length, 1);
    const copy = fs.readFileSync(path.join(app, 'package.json'));
    run(kit, ['install', '--qq-path', qq, '--destination', path.join(home, 'other')], false);
    assert.deepEqual(fs.readFileSync(path.join(app, 'package.json')), copy);
    run(kit, ['uninstall', '--qq-path', qq]);
    assert.equal(fs.readFileSync(path.join(app, 'package.json'), 'utf8'), original);
});

test('macOS signing and failures restore original executable, signature and package as one operation', { skip: !posix }, t => {
    const { base, home, env, unpack } = fixture(t);
    const kit = unpack('1.0.0');
    const qq = path.join(base, 'Applications/QQ.app');
    const root = path.join(home, 'managed');
    const probe = String.raw`
import argparse, plistlib, sys
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0, str(Path(sys.argv[1]) / "tools"))
import install_posix as support
import native_posix as native
kit, app, root = map(Path, sys.argv[1:])
resources = app / "Contents/Resources"
qq = resources / "app"; qq.mkdir(parents=True)
info = app / "Contents/Info.plist"; info.write_bytes(plistlib.dumps({"CFBundleIdentifier":"com.tencent.qq","CFBundleExecutable":"QQ"}))
exe = app / "Contents/MacOS/QQ"; exe.parent.mkdir(); exe.write_bytes(b"vendor executable")
sig = app / "Contents/_CodeSignature/CodeResources"; sig.parent.mkdir(); sig.write_bytes(b"vendor seal")
original = b'{"name":"qq-chat","productName":"QQ","author":{"name":"Tencent"},"version":"6.9","main":"./application.asar/app_launcher/index.js"}\r\n'
(qq / "package.json").write_bytes(original)
(qq / "application.asar").write_bytes(b"vendor app")
args = argparse.Namespace(action="install", qq_path=app, destination=root, profile=None)
def signing(command, **kw):
    if "--force" in command:
        exe.write_bytes(b"locally signed executable")
        sig.write_bytes(b"local seal")
with patch.object(native, "running", return_value=False), patch.object(native.subprocess, "run", side_effect=signing):
    native.run_native(args, "darwin")
    args.action="check";native.run_native(args, "darwin")
    args.action="uninstall";native.run_native(args, "darwin")
    assert exe.read_bytes()==b"vendor executable" and sig.read_bytes()==b"vendor seal"
    assert (qq/"package.json").read_bytes()==original
    args.action="install"
    def failure(bundle):
        exe.write_bytes(b"partial signature");sig.write_bytes(b"partial seal")
        raise ValueError("signing failed")
    with patch.object(native, "sign", side_effect=failure):
        try:native.run_native(args, "darwin")
        except ValueError as e:assert str(e)=="signing failed"
        else:raise AssertionError("failure was ignored")
    assert (qq/"package.json").read_bytes()==original
    assert exe.read_bytes()==b"vendor executable" and sig.read_bytes()==b"vendor seal"
    assert not (qq/".betterloader").exists()
    native.run_native(args, "darwin")
    args.action="uninstall";native.run_native(args, "darwin")
`;
    const r = spawnSync('python3', ['-I', '-c', probe, kit, qq, root], { env, encoding: 'utf8', timeout: 15000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('missing integrations, modified downloads and foreign targets never activate an entry', { skip: !posix }, t => {
    const { base, home, unpack, run } = fixture(t);
    const kit = unpack('1.0.0');
    const plugins = path.join(home, 'hosts'); fs.mkdirSync(plugins);
    const args = ['--qwqnt-plugins', plugins];
    assert.match(run(kit, ['--qq-path', path.join(base, 'absent')], false).stderr, /absent/);
    run(kit, ['install', '--loader-dir', home], false);
    const protectedHost = path.join(base, 'QQ.app/Contents/PlugIns'); fs.mkdirSync(protectedHost, { recursive: true });
    run(kit, ['install', '--qwqnt-plugins', protectedHost], false);
    assert.deepEqual(fs.readdirSync(protectedHost), []);
    fs.writeFileSync(path.join(kit, 'src/main.js'), 'changed download');
    run(kit, ['install', ...args], false);
    const root = path.join(plugins, 'betterloader-qqnt');
    assert.ok(!fs.existsSync(path.join(root, 'package.json')));
    assert.ok(!fs.existsSync(path.join(root, 'src/main.js')));
    const foreign = path.join(base, 'foreign.js'); fs.writeFileSync(foreign, 'keep');
    fs.symlinkSync(foreign, path.join(root, 'src/main.js'));
    run(kit, ['install', ...args], false);
    assert.equal(fs.readFileSync(foreign, 'utf8'), 'keep');
});
