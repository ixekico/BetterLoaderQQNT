// Optional maintainer tool. Writes to a NEW file only; builds consume the checked-in snapshot.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const [commit,output]=process.argv.slice(2);
if (!/^[a-f0-9]{40}$/.test(commit||'') || !output || fs.existsSync(output))
  throw new Error('用法：node tools/refresh-snapshot.mjs 目录仓库的完整提交 新文件.json');
const old=JSON.parse(fs.readFileSync(fileURLToPath(new URL('../catalog/sources.json',import.meta.url))));
const previous=new Map(old.entries.map(row=>[row.repo,row]));
const base='https://raw.githubusercontent.com/';
async function bytes(tail) {
  const response=await fetch(base+tail,{redirect:'error',signal:AbortSignal.timeout(15000)});
  if (!response.ok) throw new Error('HTTP '+response.status);
  const parts=[]; let total=0;
  for await (const part of response.body) {
    if ((total+=part.length)>256*1024) throw new Error('元数据体积超限');
    parts.push(part);
  }
  return Buffer.concat(parts);
}
const entries=JSON.parse(await bytes('LiteLoaderQQNT/Plugin-List/'+commit+'/plugins.json'));
if (!Array.isArray(entries)||entries.length>2000) throw new Error('目录格式无效');
const rows=Array(entries.length); let next=0;
await Promise.all(Array.from({length:4},async()=>{
  while(next<rows.length) {
    const i=next++, {repo,branch}=entries[i];
    if(!/^[\w.-]+\/[\w.-]+$/.test(repo) || !/^[\w./-]+$/.test(branch) ||
       [...repo.split('/'),...branch.split('/')].some(p=>!p||p==='.'||p==='..')) throw new Error('来源路径无效');
    const oldRow=previous.get(repo);
    const row={repo,branch,catalogName:oldRow?.catalogName || repo.split('/')[1],licenseHint:oldRow?.licenseHint || '未核实'};
    try {
      const raw=await bytes(repo+'/'+branch.split('/').map(encodeURIComponent).join('/')+'/manifest.json');
      row.manifest=JSON.parse(raw.toString('utf8').replace(/^\uFEFF/,''));
      row.manifestSha256=createHash('sha256').update(raw).digest('hex');
    } catch(error) { row.error=error.message; }
    rows[i]=row;
  }
}));
fs.writeFileSync(output,JSON.stringify({listCommit:commit,capturedOn:new Date().toISOString().slice(0,10),
  licenseHintAsOf:old.licenseHintAsOf,entries:rows},null,2)+'\n',{flag:'wx'});
console.log('%d 项，其中 %d 项未取得清单；请比较后再纳入版本库。',rows.length,rows.filter(r=>r.error).length);
