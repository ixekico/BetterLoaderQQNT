// Repack one reviewed adaptation from its complete, readable source tree.
const fs = require('node:fs');
const path = require('node:path');
const { assertPluginSlug } = require('../src/core/paths.js');
const { readManifest } = require('../src/core/manifest.js');
const { writeArchive } = require('./archive.cjs');

const slug = assertPluginSlug(process.argv[2]);
const market = path.resolve(__dirname,'../marketplace');
const source = path.join(market,'adaptations',slug), listing = path.join(market,'plugins',slug);
const manifest = readManifest(source);
const {version} = JSON.parse(fs.readFileSync(path.join(listing,'listing.json')));
if (manifest.slug !== slug || manifest.version !== version) throw new Error('源码标识或版本与上架记录不一致');
const files = {};
function collect(folder, prefix) {
    const entries = fs.readdirSync(folder,{withFileTypes:true}).sort((a,b)=>a.name < b.name ? -1 : 1);
    for (const entry of entries) {
        const name = prefix + entry.name, file = path.join(folder,entry.name);
        if (entry.isDirectory()) collect(file,name+'/');
        else if (entry.isFile()) files[name] = fs.readFileSync(file);
        else throw new Error('插件源码必须使用普通文件：'+name);
    }
}
collect(source,'');
const result = writeArchive(path.join(listing,'plugin.zip'),files);
console.log('已打包 '+slug+' '+version+'，'+result.bytes+' 字节');
