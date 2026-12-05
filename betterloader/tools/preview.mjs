import http from 'node:http';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isInside } from '../src/core/paths.js';

const mime = {
    '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
    '.json': 'application/json', '.zip': 'application/zip', '.txt': 'text/plain; charset=utf-8',
    '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png',
    '.jpg': 'image/jpeg', '.avif': 'image/avif', '.woff2': 'font/woff2'
};

export function createPreviewServer(directory, prefix = '/', legacyCache) {
    const root = fs.realpathSync(directory);
    return http.createServer((req, res) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
        let pathname;
        try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); }
        catch { res.writeHead(400).end(); return; }
        if (!pathname.startsWith(prefix) || /[\\:\x00]/.test(pathname) || pathname.split('/').some(part => part.startsWith('.'))) {
            res.writeHead(404).end(); return;
        }
        const suffix = pathname.slice(prefix.length);
        let base = root, relative = suffix;
        // Only the loopback preview can serve an opt-in private cache for beta.8 clients.
        const legacy = legacyCache && /^marketplace\/v1\/(index\.json|packages\/[a-f0-9]{64}\.zip)$/.exec(suffix);
        if (legacy) {
            const index = path.join(root, 'marketplace/v2/index.json');
            if (fs.existsSync(index)) {
                const reviewed = fs.readFileSync(index);
                const stamp = createHash('sha256').update(reviewed).digest('hex');
                const cached = path.join(legacyCache, stamp);
                if (fs.existsSync(path.join(cached, 'index.json'))) {
                    const { plugins } = JSON.parse(reviewed);
                    if (legacy[1] === 'index.json') {
                        const body = Buffer.from(JSON.stringify({ schemaVersion: 1, plugins: plugins.map(({upstream,...item}) => item) }));
                        res.writeHead(200, { 'Content-Type':'application/json; charset=utf-8', 'Content-Length':body.length, 'Cache-Control':'no-store' });
                        res.end(req.method === 'HEAD' ? undefined : body); return;
                    }
                    if (!plugins.some(p => legacy[1] === 'packages/' + p.sha256 + '.zip')) { res.writeHead(404).end(); return; }
                    base = path.join(fs.realpathSync(legacyCache), stamp); relative = legacy[1];
                }
            }
        }
        const file = path.join(base, relative, pathname.endsWith('/') ? 'index.html' : '');
        const stat = fs.statSync(file, { throwIfNoEntry: false });
        if (!stat?.isFile() || !isInside(base, fs.realpathSync(file))) { res.writeHead(404).end(); return; }
        res.writeHead(200, {
            'Content-Type': mime[path.extname(file)] || 'application/octet-stream',
            'Content-Length': stat.size, 'X-Content-Type-Options': 'nosniff'
        });
        if (req.method === 'HEAD') res.end();
        else fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
    });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const site = fileURLToPath(new URL('../dist/site/', import.meta.url));
    if (!fs.existsSync(path.join(site, 'index.html'))) throw new Error('请先运行 pnpm build');
    const port = Number(process.argv[2] || 4173);
    const legacyCache = process.argv.includes('--legacy-market-cache') ? path.resolve(site, '../private-market-cache') : undefined;
    createPreviewServer(site, '/', legacyCache).listen(port, '127.0.0.1', () => console.log('官网预览：http://127.0.0.1:' + port + '/（Ctrl+C 停止）'));
}
