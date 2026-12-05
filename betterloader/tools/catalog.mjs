import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { manifestAuthors, validateManifest } from '../src/core/manifest.js';
import { featuredRank } from '../src/core/featured-plugins.cjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const json = name => JSON.parse(fs.readFileSync(path.join(root, name), 'utf8'));
const snapshot = json('catalog/sources.json');
const notes = json('catalog/compatibility-notes.json');
const locks = new Map(json('catalog/pack-locks.json').packages.map(row => [row.repo, row]));
const directory = json('catalog/directory.json');
const marketSources = json('catalog/market-sources.json');
const categories = directory.map(({ id, label }) => ({ id, label }));
const listings = new Map();
for (const { id, label, summaries } of directory) {
  for (const [repo, summary] of Object.entries(summaries)) {
    if (listings.has(repo)) throw new Error('插件重复分类：' + repo);
    listings.set(repo, { categoryId: id, category: label, summary });
  }
}
function listing(repo) {
  const value = listings.get(repo);
  if (!value) throw new Error('缺少插件分类与用途说明：' + repo);
  return value;
}
const rows = [];
for (const entry of snapshot.entries) {
  const { repo, branch, manifest: m } = entry;
  const source = 'https://github.com/' + repo;
  const row = { id: repo.toLowerCase().replace('/', '--'), repo, branch, source,
    name: m?.name || entry.catalogName, description: m?.description || '未能取得清单，可到原仓查看。',
    maintained: false, status: 'unavailable', license: entry.licenseHint || '未核实',
    ...listing(repo), platforms: [], dependencies: [], entrypoints: [] };
  if (m) {
    Object.assign(row, { slug: m.slug, version: m.version, platforms: m.platform || [],
      dependencies: m.dependencies || [], entrypoints: Object.keys(m.injects || {}).filter(k => m.injects[k]),
      authors: manifestAuthors(m) || [], manifestSha256: entry.manifestSha256 });
    try {
      const checked = validateManifest(m, { sha256: entry.manifestSha256 });
      row.dependencies = checked.dependencies || [];
      row.status = 'reviewed';
    }
    catch (error) { row.status = 'incompatible'; row.note = error.message; }
    const release = m.repository?.release;
    row.delivery = release?.tag ?
      { kind: 'release', url: source + (release.tag === 'latest' ? '/releases/latest' : '/releases/tag/' + encodeURIComponent(release.tag)), asset: release.file || release.url || '' } :
      { kind: 'source', url: source + '/tree/' + encodeURIComponent(branch) };
  } else row.note = '目录快照中没有可读取的 v4 清单。';
  if (locks.has(repo)) row.pack = locks.get(repo);
  if (notes[repo]) row.note = [row.note, notes[repo]].filter(Boolean).join(' ');
  const market = marketSources[repo];
  if (market?.url) {
    for (const [key, value] of Object.entries(market.metadata || {})) {
      if (!['slug','name','version','platforms','dependencies','authors','entrypoints'].includes(key)) throw new Error('未知的发行清单字段：' + key);
      row[key] = value;
    }
    row.marketArchive = { repository: market.repository || repo, url: market.url, bytes: market.bytes, sha256: market.sha256 };
    row.source = 'https://github.com/' + row.marketArchive.repository;
    const archive = new URL(market.url);
    row.delivery = archive.hostname === 'codeload.github.com'
      ? { kind: 'source', url: row.source + '/tree/' + archive.pathname.split('/').at(-1) }
      : { kind: 'release', url: row.source + '/releases/tag/' + archive.pathname.split('/').at(-2) };
    if (!m) { row.status = 'reviewed'; row.description = row.summary; delete row.note; }
  } else if (market?.reason) row.marketReason = market.reason;
  rows.push(row);
}
if (listings.size !== rows.length) throw new Error('插件分类与当前社区目录条目数不一致，请核对已移除的项目。');
for (const repo of Object.keys(marketSources)) if (!listings.has(repo)) throw new Error('上游发行记录未编入目录：' + repo);
for (const dir of fs.readdirSync(path.join(root, 'plugins'), {withFileTypes:true}).filter(d => d.isDirectory())) {
  const m = validateManifest(json('plugins/' + dir.name + '/manifest.json'));
  const orig = json('plugins/' + dir.name + '/UPSTREAM.json');
  const category = orig.repo ? listing(orig.repo) : categories.find(item => item.id === orig.categoryId);
  if (!category || (!orig.repo && orig.origin !== 'BetterLoaderQQNT')) throw new Error('维护插件缺少用途分类或项目来源：' + m.slug);
  rows.push({ id:'maintained-' + m.slug, slug:m.slug, name:m.name, description:m.description, version:m.version,
    maintained:true, status:'reviewed', license:orig.license || (dir.name === 'LiteLoaderQQNT-Esc-Shortcut-Key' ? 'GPL-3.0' : 'MIT'),
    categoryId:category.categoryId || category.id, category:category.category || category.label, summary:m.description,
    platforms:m.platform, authors:m.authors, dependencies:m.dependencies || [], entrypoints:Object.keys(m.injects),
    ...(orig.repo && { repo:orig.repo, source:'https://github.com/' + orig.repo, sha:orig.commit }) });
}
for (const row of rows) {
  const priority = featuredRank(row.slug);
  if (priority && (row.maintained || row.marketArchive)) row.featured = priority;
}
const index = {schemaVersion:1, capturedOn:snapshot.capturedOn, categories,
  source:'https://github.com/LiteLoaderQQNT/Plugin-List/blob/' + snapshot.listCommit + '/plugins.json',
  communityCount:snapshot.entries.length, plugins:rows};
fs.writeFileSync(path.join(root,'catalog/index.json'), JSON.stringify(index, null, 2) + '\n');
console.log('目录：%d 个上游项目，%d 个有效清单，%d 份离线配方，%d 个本地维护版。',
  snapshot.entries.length,rows.filter(r => !r.maintained && r.status === 'reviewed').length,locks.size,rows.filter(r => r.maintained).length);
