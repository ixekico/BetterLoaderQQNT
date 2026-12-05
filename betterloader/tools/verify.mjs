import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const run = (...args) => execFileSync(process.execPath, args, { cwd: root, stdio: 'inherit' });

function runTests() {
    run(createRequire(import.meta.url).resolve('typescript/bin/tsc'), '--project', 'website/tsconfig.json', '--noEmit');
    const files = fs.readdirSync(path.join(root, 'tests'))
        .filter(name => /\.test\.[cm]js$/.test(name)).sort()
        .map(name => 'tests/' + name);
    run('--test', ...files);
}

const mode = process.argv[2] ?? 'verify';
if (mode === 'test') {
    runTests();
} else {
    if (mode !== 'build' && mode !== 'verify') throw new Error('用法：node tools/verify.mjs [build|test|verify]');
    run('tools/catalog.mjs');
    run('tools/release.cjs');
    run('website/build.mjs', '--prepared-downloads');
    if (mode === 'verify') {
        runTests();
        run('website/check-browser.mjs');
    }
    run('tools/bundle.cjs');
}
