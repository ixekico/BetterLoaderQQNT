// Only publish files explicitly emitted by this site's current build, never local-packages/.
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const { writeArchive } = require('./archive.cjs');
const root = path.resolve(__dirname,'..'), dist = path.join(root,'dist'), site = path.join(dist,'site');
const sum = bytes => createHash('sha256').update(bytes).digest('hex');
function save(filename, files) {
  return {
    ...writeArchive(path.join(dist, filename), files, { executableShellScripts: true }),
    files: Object.keys(files).length
  };
}
exports.packSource = function packSource() {
 const source={};
 for (const name of ['.gitattributes','.gitignore','README.md','LICENSE','manifest.schema.json','package.json','pnpm-lock.yaml','pnpm-workspace.yaml',
                     'src','types','docs','examples','catalog','plugins','marketplace','tests','tools','website','verification/community.json',
                     'verification/market-installs.json','verification/market-coverage.md','verification/original-runtime.md','verification/original-runtime.json',
                     'verification/plugin-settings-audit.md']) {
  if (!fs.existsSync(path.join(root,name))) continue;
  const stack=[name];
  while (stack.length) {
    const entry=stack.pop(),file=path.join(root,entry),st=fs.lstatSync(file);
    if (st.isDirectory()) {
      for (const n of fs.readdirSync(file).sort().reverse())
        if (!['.impeccable','node_modules','__pycache__','VERIFICATION.txt'].includes(n)) stack.push(entry+'/'+n);
    } else if (st.isFile()) source[entry]=fs.readFileSync(file);
    else throw new Error('源码包拒绝特殊文件：'+entry);
  }
 }
 return save('source-bundle.zip',source);
};
function refreshSourceDownload(releases) {
  const out = path.join(dist, 'downloads');
  const source = exports.packSource();
  fs.copyFileSync(path.join(dist, source.filename), path.join(out, source.filename));
  const packages = [releases.core, ...releases.plugins, source];
  fs.writeFileSync(path.join(out, 'SHA256SUMS.txt'), packages.map(p => p.sha256 + '  ' + p.filename).join('\n') + '\n');
  fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify({ ...releases, source }, null, 2) + '\n');
}
exports.refreshSourceDownload = refreshSourceDownload;

if (require.main === module && process.argv[2] === '--refresh-source') {
  refreshSourceDownload(JSON.parse(fs.readFileSync(path.join(dist, 'downloads/index.json'), 'utf8')));
} else if (require.main === module) {
  const manifest = JSON.parse(fs.readFileSync(path.join(site,'.betterloader-build.json')));
  const files = {};
  for (const name of Object.keys(manifest).sort()) {
    if (!name.split('/').every(n => /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(n))) throw new Error('站点路径无效：'+name);
    const bytes = fs.readFileSync(path.join(site,name));
    if (sum(bytes) !== manifest[name]) throw new Error('站点输出在构建后变动：'+name);
    files[name] = bytes;
  }
  const siteBundle=save('site-bundle.zip',files);
  const {source}=JSON.parse(fs.readFileSync(path.join(dist,'downloads/index.json')));
  if (sum(fs.readFileSync(path.join(dist,source.filename))) !== source.sha256) throw new Error('源码包在构建后变动');
  fs.writeFileSync(path.join(dist,'bundles.json'),JSON.stringify({site:siteBundle,source},null,2)+'\n');
  console.log('已回读静态站 %d 项、源码 %d 项。',siteBundle.files,source.files);
}
