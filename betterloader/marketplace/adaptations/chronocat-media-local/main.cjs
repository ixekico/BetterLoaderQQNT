const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { Worker } = require('node:worker_threads');

const slug = 'chronocat-media-local';
const host = require(path.join(LiteLoader.plugins['chronocat-local-engines'].path.plugin, 'index.cjs'));
const method = 'chronocat.internal.media.ntsilk.encode';
const maxBytes = 24 * 1024 * 1024;
function transcode(wav) {
    return new Promise((resolve,reject) => {
        const worker = new Worker(path.join(__dirname,'worker.cjs'), {workerData:wav});
        const timer = setTimeout(() => { reject(new Error('音频转换超时')); void worker.terminate(); }, 30000);
        worker.once('error', reject);
        worker.once('message', result => result.error ? reject(new Error(result.error)) : resolve(result));
        worker.once('exit', () => { clearTimeout(timer); reject(new Error('音频转换进程已结束')); });
    });
}
const ready = host.load({ name:'engine-media', version:'0.2.19', apply(ctx) {
    ctx.chronocat.api.register('engine-media')(method, async ({srcPath,dstPath}) => {
        const file = await fs.open(srcPath,'r');
        let wav;
        try {
            const stat = await file.stat();
            if (!stat.isFile() || stat.size > maxBytes) throw new Error('请选择两分钟以内的 WAV 音频');
            wav = await file.readFile();
        } finally { await file.close(); }
        const result = await transcode(wav);
        await fs.writeFile(dstPath,result.data,{ flag:'wx', mode:0o600 });
        return { duration:Math.round(result.duration / 10), waveAmplitudes:undefined };
    });
} });
let busy = false;
LiteLoader.api.ipc.handle(slug, { async encode(_event, wav) {
    if (!(wav instanceof Uint8Array) || wav.length < 44 || wav.length > maxBytes) throw new Error('音频数据无效或过大');
    if (busy) throw new Error('请等待当前转换完成');
    busy = true;
    try {
        await ready;
        const dir = await fs.mkdtemp(path.join(os.tmpdir(),'bl-local-silk-'));
        try {
            const srcPath = path.join(dir,'input.wav'), dstPath = path.join(dir,'output.silk');
            await fs.writeFile(srcPath,wav,{mode:0o600});
            const result = await host.api[method]({srcPath,dstPath});
            return { data:Uint8Array.from(await fs.readFile(dstPath)), duration:result.duration };
        } finally { await fs.rm(dir,{recursive:true,force:true}); }
    } finally { busy = false; }
} });
