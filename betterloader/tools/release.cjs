const fs = require('node:fs');
const path = require('node:path');
const { receiptName, createReceipt } = require('../src/core/plugin-package.js');
const { createRequire } = require('node:module');
const { writeArchive } = require('./archive.cjs');
const { withInstallers } = require('./setup/package.cjs');
const { readManifest } = require('../src/core/manifest.js');
const { entryFromManifest, marketURL } = require('../src/core/marketplace.js');
const { orderFeatured } = require('../src/core/featured-plugins.cjs');

const root = path.resolve(__dirname, '..');
const out = path.join(root, 'dist/downloads');
fs.mkdirSync(out, {recursive:true});
const json = x => Buffer.from(JSON.stringify(x, null, 2) + '\n');
function tree(dir, files = {}, prefix = '') {
  for (const entry of fs.readdirSync(dir, {withFileTypes:true}).sort((a,b) => a.name < b.name ? -1 : 1)) {
    const name = prefix + entry.name, full = path.join(dir, entry.name);
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    if (entry.isDirectory()) tree(full, files, name + '/');
    else if (entry.isFile()) files[name] = fs.readFileSync(full);
    else throw new Error('发行目录内不允许链接或设备文件：' + name);
  }
  return files;
}
function emit(filename, files, options) {
  const ordered = Object.fromEntries(Object.entries(files).sort(([a], [b]) => a < b ? -1 : 1));
  return writeArchive(path.join(out, filename), ordered, options);
}
const pkg = require('../package.json');
const coreFiles = tree(path.join(root,'src'), {}, 'src/');
for (const folder of ['docs','types','examples']) tree(path.join(root,folder),coreFiles,folder+'/');
for (const name of ['LICENSE','README.md','manifest.schema.json','catalog/index.json','catalog/pack-locks.json','tools/prepare_plugin.py','marketplace/README.md'])
  coreFiles[name] = fs.readFileSync(path.join(root,name));
const { scripts, devDependencies, packageManager, engines, ...runtimePackage } = pkg;
coreFiles['package.json'] = json(runtimePackage);
const dependencies = new Set();
function include(name, resolveFrom) {
  if (dependencies.has(name)) return;
  dependencies.add(name);
  const manifest = resolveFrom.resolve(name + '/package.json');
  tree(path.dirname(manifest),coreFiles,'node_modules/' + name + '/');
  for (const child of Object.keys(require(manifest).dependencies || {})) include(child,createRequire(manifest));
}
for (const dep of Object.keys(pkg.dependencies)) include(dep,require);
const plugins = [];
const directory = JSON.parse(coreFiles['catalog/index.json']);
const market = { schemaVersion: 1, categories: directory.categories.map(c => c.label), plugins: [] };
if (process.env.BETTERLOADER_MARKET_URL) market.endpoint = marketURL(process.env.BETTERLOADER_MARKET_URL);
const marketDir = path.join(root, 'dist/marketplace');
fs.mkdirSync(marketDir, { recursive: true });
for (const dir of fs.readdirSync(path.join(root,'plugins')).sort()) {
  const folder = path.join(root,'plugins',dir), m = readManifest(folder);
  const files = tree(folder);
  for (const name of ['LICENSE','NOTICE.md','UPSTREAM.json','README.md'])
    if (!Object.hasOwn(files,name)) throw new Error('缺少插件归属或使用说明：' + name);
  files[receiptName] = json(createReceipt(m, files));
  const archive = emit(m.slug+'-'+m.version+'.zip',files);
  plugins.push({slug:m.slug,version:m.version,...archive});
  const listing = directory.plugins.find(item => item.maintained && item.slug === m.slug && item.version === m.version && item.status === 'reviewed');
  if (!listing) throw new Error('维护插件缺少相应版本的目录记录：' + m.slug);
  market.plugins.push(entryFromManifest(m, listing.category, archive));
  const name = archive.sha256 + '.zip';
  coreFiles['marketplace/' + name] = fs.readFileSync(path.join(out, archive.filename));
  fs.writeFileSync(path.join(marketDir, name), coreFiles['marketplace/' + name]);
}
market.plugins = orderFeatured(market.plugins);
coreFiles['marketplace/index.json'] = json(market);
fs.writeFileSync(path.join(marketDir, 'index.json'), coreFiles['marketplace/index.json']);
const core = {version:pkg.version, runtimeDependencies:[...dependencies], ...emit('BetterLoaderQQNT-' + pkg.version + '.zip',
  withInstallers(coreFiles, pkg.version), { executableShellScripts: true })};
if (core.bytes > 1024*1024) throw new Error('核心压缩包超过 1 MiB 预算');
require('./bundle.cjs').refreshSourceDownload({ core, plugins });
console.log('发行包回读通过：%s B 核心，%d 个独立插件。',core.bytes,plugins.length);
