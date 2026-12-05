const { parentPort, workerData } = require('node:worker_threads');
const codec = require('./codec/index.cjs');

async function encode(wav) {
    const view = Buffer.from(wav);
    if (view.length < 44 || view.toString('ascii',0,4) !== 'RIFF' || view.toString('ascii',8,12) !== 'WAVE') {
        throw new Error('请选择 PCM WAV 文件');
    }
    // Walk the bounded RIFF chunks before passing a PCM view into the codec.
    const end = view.readUInt32LE(4) + 8;
    if (end > view.length) throw new Error('WAV 数据截断');
    let format, pcm;
    for (let offset = 12; offset + 8 <= end;) {
        const name = view.toString('ascii',offset,offset+4);
        const length = view.readUInt32LE(offset+4), start = offset + 8;
        if (length > end - start) throw new Error('WAV 数据截断');
        if (name === 'fmt ' && length >= 16) {
            format = { code:view.readUInt16LE(start), channels:view.readUInt16LE(start+2),
                sampleRate:view.readUInt32LE(start+4), bits:view.readUInt16LE(start+14) };
        }
        if (name === 'data') pcm = view.subarray(start,start+length);
        offset = start + length + (length & 1);
    }
    if (format?.code !== 1 || ![1,2].includes(format.channels) || format.bits !== 16 ||
        ![8000,12000,16000,24000,32000,44100,48000].includes(format.sampleRate) || !pcm?.length || pcm.length % (2 * format.channels)) {
        throw new Error('需要单声道或双声道的 16 位 PCM WAV');
    }
    if (pcm.length > format.sampleRate * format.channels * 2 * 120) throw new Error('请选择两分钟以内的音频');
    if (format.channels === 2) {
        const mono = Buffer.alloc(pcm.length / 2);
        for (let i = 0; i < pcm.length; i += 4) mono.writeInt16LE(Math.round((pcm.readInt16LE(i) + pcm.readInt16LE(i+2)) / 2), i/2);
        pcm = mono;
    }
    const { data, duration } = await codec.encode(pcm,format.sampleRate);
    parentPort.postMessage({data,duration}, [data.buffer]);
}
encode(workerData).catch(error => parentPort.postMessage({error:error.message}));
