const { assertPluginSlug } = require('./paths.js');
const { properties } = require('../../manifest.schema.json');

// The market accepts distributable ZIPs. Local installation retains its own larger budget.
const maxPackageBytes = 16 * 1024 * 1024;
const maxIndexBytes = 2 * 1024 * 1024;
const digestPattern = /^[a-f0-9]{64}$/;
const platforms = properties.platform.items.enum;

function marketURL(value) {
    const url = new URL(value);
    const local = url.protocol === 'http:' && ['127.0.0.1', '[::1]'].includes(url.hostname);
    if ((!local && url.protocol !== 'https:') || url.username || url.password || url.search || url.hash) {
        throw new Error('市场地址须使用 HTTPS，本机测试可使用回环地址');
    }
    if (!url.pathname.endsWith('/')) url.pathname += '/';
    return url.href;
}

function marketEntry(value) {
    const slug = assertPluginSlug(value?.slug);
    const { name, version, description, category, platform, dependencies, authors, sha256, bytes } = value;
    if (!Array.isArray(authors) || !authors.length || authors.length > 32) throw new Error('插件市场缺少作者资料');
    for (const [text, max] of [[name, 120], [version, 80], [description, 2000], [category, 40], ...authors.map(a => [a, 120])]) {
        if (typeof text !== 'string' || !text.trim() || text.length > max || /[\x00-\x08\x0b-\x1f\x7f]/.test(text)) throw new Error('插件市场资料不完整或过长');
    }
    if (!Array.isArray(platform) || !platform.length || platform.length > platforms.length || !platform.every(p => platforms.includes(p)) ||
        !Array.isArray(dependencies) || dependencies.length > 100 || !Number.isSafeInteger(bytes) || bytes < 1 || bytes > maxPackageBytes ||
        typeof sha256 !== 'string' || !digestPattern.test(sha256)) throw new Error('插件市场包记录无效');
    return { slug, name, version, description, category, authors, platform, dependencies: dependencies.map(assertPluginSlug), bytes, sha256 };
}

function entryFromManifest(manifest, category, archive) {
    return marketEntry({ ...manifest, category, authors: manifest.authors.map(a => a.name), dependencies: manifest.dependencies || [],
        bytes: archive.bytes, sha256: archive.sha256 });
}

function officialArchive(source) {
    const { repository, url } = source || {};
    if (typeof repository !== 'string' || !/^[a-z0-9-]+\/[a-z0-9_.-]+$/i.test(repository) ||
        typeof url !== 'string' || !URL.canParse(url)) throw new Error('上游发行来源无效');
    const address = new URL(url);
    const [owner, repo, ...parts] = address.pathname.slice(1).split('/');
    const release = address.hostname === 'github.com' && parts.length === 4 && parts[0] === 'releases' && parts[1] === 'download' &&
        parts.slice(2).every(p => /^[\w.%+-]+$/.test(p) && !/%(?:2f|5c|00)/i.test(p));
    const commit = address.hostname === 'codeload.github.com' && parts.length === 2 && parts[0] === 'zip' && /^[a-f0-9]{40}$/.test(parts[1]);
    if (address.protocol !== 'https:' || address.username || address.password || address.port || address.search || address.hash ||
        (owner + '/' + repo).toLowerCase() !== repository.toLowerCase() || !(release || commit)) throw new Error('只允许已锁定的作者发行包或提交归档');
    return { repository, url: address.href };
}

function marketIndex(value, version = 1) {
    if (value?.schemaVersion !== version || !Array.isArray(value.plugins) || value.plugins.length > 2000) throw new Error('无法识别插件市场索引');
    const plugins = value.plugins.map(item => {
        const plugin = marketEntry(item);
        if (version === 2 && item.variantOf !== undefined) plugin.variantOf = assertPluginSlug(item.variantOf);
        if (version === 2 && item.upstream !== undefined) plugin.upstream = officialArchive(item.upstream);
        return plugin;
    });
    if (new Set(plugins.map(p => p.slug.toLowerCase())).size !== plugins.length) throw new Error('插件市场有重复标识');
    return plugins;
}

async function readLimited(stream, limit) {
    const chunks = [];
    let size = 0;
    for await (const chunk of stream) {
        size += chunk.length;
        if (size > limit) throw new Error('数据超过大小限制');
        chunks.push(chunk);
    }
    return Buffer.concat(chunks, size);
}

module.exports = { marketURL, entryFromManifest, marketIndex, maxPackageBytes, maxIndexBytes, readLimited, digestPattern };
