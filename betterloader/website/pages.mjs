import { fileURLToPath } from 'node:url';
import { tsImport } from 'tsx/esm/api';
import { palettes } from './palette.mjs';
import { text, webLink } from './markdown.mjs';

const { renderSite } = await tsImport('./ui/server.tsx', {
    parentURL: import.meta.url,
    tsconfig: fileURLToPath(new URL('./tsconfig.json', import.meta.url))
});

export const brandFile = 'assets/layers.svg';

function downloadInfo({ filename, bytes, version }) {
    return { filename, bytes, version };
}

export function renderPages(files, docs, releases, { plugins, categories }, packages, repositoryUrl) {
    const market = new Map(JSON.parse(files.get('marketplace/v2/index.json')).plugins.map(p => [p.slug, p]));
    const scoped = new Map();
    for (const entry of market.values()) {
        if (!entry.variantOf) continue;
        if (!scoped.has(entry.variantOf)) scoped.set(entry.variantOf, []);
        scoped.get(entry.variantOf).push({ name:entry.name, description:entry.description });
    }
    const books = [...docs.values()].map(({ page, title, outline }) => ({ page, title, outline }));
    function add(file, title, content) {
        const base = '../'.repeat(file.split('/').length - 1);
        const brandUrl = base + brandFile;
        const data = { base, brandUrl, books, sourceFile: releases.source?.filename, repositoryUrl, content };
        // Script data is raw text in HTML, even when its MIME type is JSON.
        const payload = JSON.stringify(data).replaceAll('<', '\\u003c');
        files.set(file, `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="darkreader-lock" content="">
<meta name="color-scheme" content="light dark only"><title>${text(title)} · BetterLoaderQQNT</title>
${Object.entries(palettes).map(([scheme, palette]) => `<meta name="theme-color" data-scheme="${scheme}" media="(prefers-color-scheme: ${scheme})" content="${palette.bg}">`).join('\n')}
<link rel="icon" type="image/svg+xml" href="${brandUrl}">
<script src="${base}assets/appearance.js"></script><link rel="stylesheet" href="${base}assets/site.css"></head>
<body><div id="app">${renderSite(data)}</div><script type="application/json" id="page-data">${payload}</script>
<script defer src="${base}assets/${'rows' in content ? 'catalog' : 'site'}.js"></script></body></html>\n`);
    }
    const rows = plugins.map(p => ({
        id: p.id, name: p.name, version: p.version, platforms: p.platforms || [],
        categoryId: p.categoryId, category: p.category, summary: p.summary,
        maintained: Boolean(p.maintained), featured: p.featured || 0,
        searchText: [p.name, p.slug, p.repo, p.description, p.category, p.version, ...(p.dependencies || [])]
            .filter(Boolean).join(' ')
    }));
    add('index.html', 'QQNT 插件框架', { kind: 'home', core: downloadInfo(releases.core), rows, categories });
    files.set('compare.html', files.get('index.html'));
    add('plugins/index.html', '插件目录', { kind: 'catalog', rows, categories });
    for (const p of plugins) {
        const variants = plugins.filter(other => other.id !== p.id && p.repo && other.repo?.toLowerCase() === p.repo.toLowerCase())
            .map(({ id, version, maintained }) => ({ id, version, maintained: Boolean(maintained) }));
        const dependencies = (p.dependencies || []).map(slug => {
            const choices = plugins.filter(other => other.slug?.toLowerCase() === slug.toLowerCase());
            const target = choices.find(other => Boolean(other.maintained) === Boolean(p.maintained)) || choices[0];
            return { slug, id: target?.id };
        });
        const item = {
            id: p.id, name: p.name, slug: p.slug, version: p.version, summary: p.summary, description: p.description,
            maintained: p.maintained, marketName: p.maintained ? p.name : market.get(p.slug)?.name, marketReason: p.marketReason, scopedPorts: scoped.get(p.slug) || [],
            featuredArchive: p.featured && market.has(p.slug) ? webLink(market.get(p.slug).upstream?.url) : undefined,
            status: p.status, platforms: p.platforms, license: p.license,
            category: p.category, entrypoints: p.entrypoints, dependencies, variants, authors: p.authors,
            repo: p.repo, source: webLink(p.source), sha: p.sha, note: p.note,
            maintainedSource: p.maintained && releases.source ? releases.source.filename : undefined,
            delivery: p.delivery && { kind: p.delivery.kind, url: webLink(p.delivery.url) },
            pack: p.pack && { sourceUrl: webLink(p.pack.sourceUrl), inputBytes: p.pack.inputBytes }
        };
        const local = p.maintained ? downloadInfo(packages.get(p.slug)) : undefined;
        add('plugins/' + p.id + '.html', p.name, { kind: 'plugin', item, local });
    }
    for (const { title, page, outline, article } of docs.values()) {
        add('docs/' + page, title, { kind: 'book', book: { title, page, outline }, article });
    }
}
