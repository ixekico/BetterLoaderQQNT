import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { renderDocument } from './markdown.mjs';
import { brandFile, renderPages } from './pages.mjs';
import { buildMarket } from '../tools/marketplace.cjs';
import { build as bundle } from 'esbuild';
import postcss from 'postcss';
import tailwind from '@tailwindcss/postcss';
import Layer from 'reicon/icons/Layer';
import { palettes, paletteCSS } from './palette.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const project = path.dirname(here);
const sha256 = buffer => createHash('sha256').update(buffer).digest('hex');
const safeId = /^[a-z\d][a-z\d._-]*$/i;

// Compile once per process, including when several fixture sites are generated.
const cssEntry = path.join(here, 'index.css');
const [clientBundle, compiledStyles] = await Promise.all([
    bundle({
        absWorkingDir: here, entryPoints: { site: 'ui/client.tsx', catalog: 'ui/catalog-client.ts', appearance: 'ui/appearance.ts' }, outdir: 'compiled', tsconfig: 'tsconfig.json',
        bundle: true, format: 'iife', platform: 'browser', target: 'es2022', minify: true, write: false, metafile: true,
        legalComments: 'eof', define: { 'process.env.NODE_ENV': '"production"' }
    }),
    postcss([tailwind({ base: here, optimize: { minify: true } })]).process(readFileSync(cssEntry, 'utf8'), { from: cssEntry })
]);
const font = readFileSync(fileURLToPath(import.meta.resolve('@fontsource-variable/geist/files/geist-latin-wght-normal.woff2')));
const stylesheet = compiledStyles.css.replace(/url\([^)]*geist-latin\.woff2["']?\)/g, () => `url("data:font/woff2;base64,${font.toString('base64')}")`);

function bundleLicenses() {
    const packageDirs = new Set(['tailwindcss', 'tw-animate-css', 'shadcn'].map(name => path.join(here, 'node_modules', name)));
    const separator = path.sep + 'node_modules' + path.sep;
    const inputs = Object.values(clientBundle.metafile.outputs).flatMap(output => Object.entries(output.inputs));
    for (const [source, contribution] of inputs) {
        if (!contribution.bytesInOutput) continue;
        const file = path.resolve(here, source);
        const pos = file.lastIndexOf(separator);
        if (pos < 0) continue;
        const start = pos + separator.length;
        const parts = file.slice(start).split(path.sep);
        const name = parts[0].startsWith('@') ? parts.slice(0, 2).join(path.sep) : parts[0];
        packageDirs.add(path.join(file.slice(0, start), name));
    }
    const notices = [];
    for (const dir of packageDirs) {
        const { name, version } = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
        // The Reicon npm archive omits LICENSE; its upstream file is shipped separately.
        if (name === 'reicon') continue;
        const filename = readdirSync(dir).find(file => /^licen[cs]e(?:\.(?:md|txt))?$/i.test(file));
        if (!filename) throw new Error('缺少依赖许可证：' + name);
        notices.push(name + '@' + version + '\n\n' + readFileSync(path.join(dir, filename), 'utf8').trim());
    }
    return notices.sort().join('\n\n') + '\n';
}
const dependencyNotices = bundleLicenses();

export async function buildWebsite(root = project, out = path.join(root, 'dist/site')) {
    const catalog = JSON.parse(readFileSync(path.join(root, 'catalog/index.json'), 'utf8'));
    const releaseDir = path.join(root, 'dist/downloads');
    const releases = JSON.parse(readFileSync(path.join(releaseDir, 'index.json'), 'utf8'));
    const docs = new Map();
    const docsRoot = path.join(root, 'docs');
    const requiredDocs = ['install.md', 'user.md', 'developer.md', 'deployment.md'];
    const docFiles = readdirSync(docsRoot).filter(file => file.endsWith('.md')).sort();
    for (const file of requiredDocs) {
        if (!docFiles.includes(file)) throw new Error(`缺少官网文档：${file}`);
    }
    for (const file of [...requiredDocs, ...docFiles.filter(file => !requiredDocs.includes(file))]) {
        const body = readFileSync(path.join(docsRoot, file), 'utf8');
        const title = body.match(/^# (.+)$/m)?.[1]?.trim();
        if (!title) throw new Error(`文档缺少一级标题：${file}`);
        docs.set(file, { title, body, page: file.slice(0, -3) + '.html' });
    }
    for (const [name, doc] of docs) {
        doc.outline = [];
        doc.article = renderDocument(doc.body, name, docs, doc.outline);
    }
    const files = await buildMarket(root, catalog);
    const repo = process.env.GITHUB_REPOSITORY;
    const deploymentRepo = repo && /^[a-z\d-]+\/[a-z\d_.-]+$/i.test(repo) ? 'https://github.com/' + repo : undefined;
    const repositoryUrl = deploymentRepo || 'https://github.com/ixekico/BetterLoaderQQNT';
    const guide = deploymentRepo ? deploymentRepo + '/tree/HEAD/betterloader/marketplace' : '../docs/developer.html#投稿到插件市场';
    files.set('marketplace/index.html', '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>插件投稿</title>' +
        '<meta http-equiv="refresh" content="0;url=' + guide + '"><a href="' + guide + '">通过 GitHub PR 投稿</a></html>');
    const { core } = releases;
    const packages = new Map();
    const downloads = [core, ...releases.plugins, ...(releases.source ? [releases.source] : [])];
    for (const p of downloads) {
        if (!p.filename?.split('/').every(part => safeId.test(part)) || !p.filename.endsWith('.zip'))
            throw new Error(`发布包文件名无效：${p.filename}`);
        const bytes = readFileSync(path.join(releaseDir, p.filename));
        if (bytes.length !== p.bytes || sha256(bytes) !== p.sha256)
            throw new Error(`发布包校验失败：${p.filename}`);
        const output = 'downloads/' + p.filename;
        if (files.has(output)) throw new Error(`重复发布包：${p.filename}`);
        files.set(output, bytes);
        if (p !== core && p !== releases.source) {
            if (!p.slug || packages.has(p.slug)) throw new Error(`重复或缺失发布包标识：${p.slug}`);
            packages.set(p.slug, p);
        }
    }
    files.set('downloads/index.json', readFileSync(path.join(releaseDir, 'index.json')));
    files.set('catalog.json', JSON.stringify(catalog));

    const seen = new Set();
    const plugins = catalog.plugins;
    for (const p of plugins) {
        if (typeof p.id !== 'string' || !safeId.test(p.id) || p.id.toLowerCase() === 'index' || seen.has(p.id.toLowerCase())) throw new Error(`重复或无效的目录标识：${p.id}`);
        seen.add(p.id.toLowerCase());
        if (p.maintained && !packages.has(p.slug)) throw new Error(`目录缺少维护包：${p.slug}`);
    }
    const maintained = plugins.filter(p => p.maintained);
    const maintainedSlugs = new Set(maintained.map(p => p.slug));
    for (const slug of packages.keys()) {
        if (!maintainedSlugs.has(slug)) throw new Error(`维护包未编入目录：${slug}`);
    }

    renderPages(files, docs, releases, catalog, packages, repositoryUrl);
    const mark = Layer.toSvg({ size: 24, strokeWidth: 1.5 });
    files.set(brandFile, mark.replace('</svg>', `<style>svg{color:${palettes.light.tx}}@media(prefers-color-scheme:dark){svg{color:${palettes.dark.tx}}}</style></svg>`));
    for (const file of clientBundle.outputFiles) files.set('assets/' + path.basename(file.path), Buffer.from(file.contents));
    files.set('assets/site.css', stylesheet + paletteCSS);
    for (const mode of ['light', 'dark']) {
        const name = 'assets/plugin-manager-' + mode + '.webp';
        files.set(name, readFileSync(path.join(here, name)));
    }
    files.set('assets/dependency-licenses.txt', dependencyNotices);
    files.set('assets/geist-license.txt', readFileSync(fileURLToPath(import.meta.resolve('@fontsource-variable/geist/LICENSE'))));
    for (const license of ['reicon-license.txt', 'layro-licenses.txt']) {
        files.set('assets/' + license, readFileSync(path.join(here, 'assets', license)));
    }

    mkdirSync(out, { recursive: true });
    // Remove only stale files from our last build whose contents still match.
    const stamp = path.join(out, '.betterloader-build.json');
    const previous = existsSync(stamp) ? JSON.parse(readFileSync(stamp, 'utf8')) : {};
    const hashes = Object.create(null);
    for (const [id, body] of files) {
        const dest = path.join(out, id);
        hashes[id] = sha256(body);
        mkdirSync(path.dirname(dest), { recursive: true });
        writeFileSync(dest, body);
    }
    for (const [id, hash] of Object.entries(previous)) {
        if (Object.hasOwn(hashes, id) || !id.split('/').every(part => safeId.test(part))) continue;
        const file = path.join(out, id);
        if (existsSync(file) && sha256(readFileSync(file)) === hash) unlinkSync(file);
    }
    writeFileSync(stamp, JSON.stringify(hashes, null, 2) + '\n');
    return { output: out, plugins: plugins.length, maintained: maintained.length, documents: docs.size, packages: packages.size + 1 };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
    if (!process.argv.slice(2).includes('--prepared-downloads')) {
        execFileSync(process.execPath, [path.join(project, 'tools/bundle.cjs'), '--refresh-source'], { stdio: 'inherit' });
    }
    console.log(JSON.stringify(await buildWebsite(), null, 2));
}
