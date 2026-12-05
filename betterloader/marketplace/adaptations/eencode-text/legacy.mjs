const utf8 = new TextEncoder();
const maxText = 1024 * 1024;
const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
function fromHex(text) {
    if (!text.length || text.length % 2 || /[^a-f0-9]/i.test(text)) throw new Error('密文中的十六进制数据无效');
    return Uint8Array.from(text.match(/../g), value => parseInt(value, 16));
}
async function aes(textKey, usage) {
    const raw = utf8.encode(textKey);
    if (raw.byteLength !== 32) throw new Error('请输入旧版 AES 设置中使用的 32 字节文本密钥');
    return crypto.subtle.importKey('raw', raw, {name:'AES-CTR'}, false, [usage]);
}
export async function encodeChain(chain, textKey) {
    const body = utf8.encode('pgd:' + chain.contentToString());
    if (body.byteLength > maxText) throw new Error('文本超过 1 MiB');
    // Old clients read characters before the separator as a 16-byte IV.
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const iv = Array.from(crypto.getRandomValues(new Uint8Array(16)), value => alphabet[value & 63]).join('');
    const encrypted = await crypto.subtle.encrypt({name:'AES-CTR', length:128, counter:utf8.encode(iv)}, await aes(textKey,'encrypt'), body);
    return 'pge:' + iv + '*' + hex(new Uint8Array(encrypted));
}
export async function decodeText(packet, textKey) {
    if (packet.length > 2 * maxText + 40 || !packet.startsWith('pge:')) throw new Error('请选择 pge: 开头的旧版文本密文');
    const data = packet.slice(4);
    const star = data.indexOf('*'), colon = data.indexOf(':');
    let iv, payload;
    if (star === 16) { iv = utf8.encode(data.slice(0,star)); payload = data.slice(star+1); }
    else if (colon === 32) { iv = fromHex(data.slice(0,colon)); payload = data.slice(colon+1); }
    else { iv = utf8.encode(textKey).slice(0,16); payload = data; }
    if (iv.length !== 16) throw new Error('密文 IV 无效');
    const decrypted = await crypto.subtle.decrypt({name:'AES-CTR', length:128, counter:iv}, await aes(textKey,'decrypt'), fromHex(payload));
    const text = new TextDecoder('utf-8',{fatal:true}).decode(decrypted);
    if (!text.startsWith('pgd:')) throw new Error('密钥或密文不匹配');
    return text.slice(4);
}
