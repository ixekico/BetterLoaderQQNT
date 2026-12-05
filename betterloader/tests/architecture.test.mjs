import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { analyze } from '../tools/architecture.mjs';

test('runtime, maintained packages and build tools respect their module boundaries', () => {
    assert.deepEqual(analyze().errors, []);
});

test('the dependency check reports cycles, imports across processes and unresolved files', t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-dependencies-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    for (const dir of ['src/core', 'src/main', 'tools', 'examples', 'plugins', 'website']) {
        fs.mkdirSync(path.join(root, dir), { recursive: true });
    }
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ dependencies: { '@demo/runtime': '1' } }));
    fs.writeFileSync(path.join(root, 'src/core/x.js'), "export * from '../main/y.js'; import('./missing.js'); require('fflate'); require('@demo/runtime/subpath');");
    fs.writeFileSync(path.join(root, 'src/main/y.js'), "require('../core/x.js');");
    const { errors } = analyze(root);
    assert.equal(errors.length, 4);
    assert.ok(errors.some(message => message.includes('未声明依赖 fflate')));
    assert.ok(errors.some(message => message.includes('循环依赖')));
    assert.ok(errors.some(message => message.includes('跨层依赖')));
    assert.ok(errors.some(message => message.includes('无法解析')));
});


test('website dependency analysis follows TSX source and skips installed packages', t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-workspace-boundary-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    for (const dir of ['src/core', 'tools', 'examples', 'plugins', 'website/ui', 'website/node_modules/fake']) {
        fs.mkdirSync(path.join(root, dir), { recursive: true });
    }
    fs.writeFileSync(path.join(root, 'package.json'), '{"dependencies":{}}');
    fs.writeFileSync(path.join(root, 'website/ui/entry.tsx'), "import { item } from '@/ui/item'; export const entry = <div>{item}</div>;");
    fs.writeFileSync(path.join(root, 'website/ui/item.ts'), "import '../../src/core/bad.js'; export const item = 'hello';");
    fs.writeFileSync(path.join(root, 'src/core/bad.js'), '');
    fs.writeFileSync(path.join(root, 'website/node_modules/fake/vendor.js'), "require('./missing');");
    const { graph, errors } = analyze(root);
    assert.deepEqual([...graph.get('website/ui/entry.tsx')], ['website/ui/item.ts']);
    assert.equal(graph.has('website/node_modules/fake/vendor.js'), false);
    assert.deepEqual(errors, ['website/ui/item.ts:1 跨层依赖 src/core/bad.js']);
});
