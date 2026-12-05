import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { createPreviewServer } from '../tools/preview.mjs';

test('private beta.8 download cache expires when the reviewed Pages index changes', async t => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-legacy-preview-'));
    t.after(() => fs.rmSync(temp,{recursive:true,force:true}));
    const root = path.join(temp,'site'), cache = path.join(temp,'private');
    const v2 = path.join(root,'marketplace/v2');
    for (const version of ['v1','v2']) fs.mkdirSync(path.join(root,'marketplace',version),{recursive:true});
    fs.writeFileSync(path.join(root,'marketplace/v1/index.json'),'public');
    const published = { slug:'example',sha256:'a'.repeat(64) };
    const current = JSON.stringify({schemaVersion:2,plugins:[{...published,upstream:{repository:'author/example'}}]});
    fs.writeFileSync(path.join(v2,'index.json'),current);
    const stamp = createHash('sha256').update(current).digest('hex');
    const cached = path.join(cache,stamp);
    fs.mkdirSync(path.join(cached,'packages'),{recursive:true});
    fs.writeFileSync(path.join(cached,'index.json'),'private');
    const pkg = 'packages/' + 'a'.repeat(64) + '.zip';
    fs.writeFileSync(path.join(cached,pkg),'archived');
    const alias = path.join(temp, 'cache-alias');
    fs.symlinkSync(cache, alias, 'junction');
    const server = createPreviewServer(root,'/project/',alias);
    server.listen(0,'127.0.0.1'); await once(server,'listening');
    try {
        const base = 'http://127.0.0.1:'+server.address().port+'/project/marketplace/v1/';
        assert.deepEqual(await (await fetch(base+'index.json')).json(),{schemaVersion:1,plugins:[published]});
        assert.equal(await (await fetch(base+pkg)).text(),'archived');
        const stale = 'packages/' + 'b'.repeat(64) + '.zip';
        fs.writeFileSync(path.join(cached,stale),'retired');
        assert.equal((await fetch(base+stale)).status,404);
        fs.writeFileSync(path.join(v2,'index.json'),'withdrawn');
        assert.equal(await (await fetch(base+'index.json')).text(),'public');
        assert.equal((await fetch(base+pkg)).status,404);
    } finally { await new Promise(done=>server.close(done)); }
});

test('preview and browser QA serve identical resources at root and nested paths', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-preview-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.writeFileSync(path.join(dir, 'index.html'), 'home');
    fs.writeFileSync(path.join(dir, 'cover.webp'), 'art');
    for (const prefix of ['/', '/preview/site/']) {
        const server = createPreviewServer(dir, prefix);
        server.listen(0, '127.0.0.1');
        await once(server, 'listening');
        try {
            const base = 'http://127.0.0.1:' + server.address().port + prefix;
            assert.equal(await (await fetch(base)).text(), 'home');
            const head = await fetch(base + 'cover.webp', { method: 'HEAD' });
            assert.equal(head.headers.get('content-type'), 'image/webp');
            assert.equal(head.headers.get('content-length'), '3');
            assert.equal(await head.text(), '');
            assert.equal((await fetch(base + 'missing')).status, 404);
            assert.equal((await fetch(base, { method: 'POST' })).status, 405);
        } finally {
            await new Promise(resolve => server.close(resolve));
        }
    }
});
