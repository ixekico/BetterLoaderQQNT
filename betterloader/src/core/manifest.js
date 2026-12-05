const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const legacyPrerequisites = require('./legacy-prerequisites.json');
const { assertPluginSlug, safeRelative, contained, canonicalPath, realPathInside, assertRealInside } = require('./paths.js');

const { properties } = require('../../manifest.schema.json');
const platforms = new Set(properties.platform.items.enum);
const types = new Set(properties.type.enum);
const phases = Object.freeze(Object.keys(properties.injects.properties));

function manifestAuthors(manifest) {
    if (manifest.authors === undefined && manifest.author !== undefined) return [manifest.author];
    return manifest.authors;
}

function validateManifest(manifest, source) {
    if (manifest?.manifest_version !== 4) throw new Error('仅支持 manifest v4');
    // Some v4 releases shipped the early singular spelling. Normalize just
    // that shape for consumers; checksums still cover the author's exact bytes.
    const authors = manifestAuthors(manifest);
    if (authors !== manifest.authors) manifest = { ...manifest, authors };
    assertPluginSlug(manifest.slug);
    for (const key of ['name', 'version', 'description']) {
        if (typeof manifest[key] !== 'string' || !manifest[key].trim()) throw new Error(`清单缺少 ${key}`);
    }
    if (manifest.type !== undefined && !types.has(manifest.type)) throw new Error('清单类型无效');
    if (!Array.isArray(manifest.platform) || !manifest.platform.length || manifest.platform.some(p => !platforms.has(p))) throw new Error('清单平台无效');
    if (!Array.isArray(manifest.authors) || !manifest.authors.length || manifest.authors.some(a => typeof a?.name !== 'string' || !a.name.trim() || (a.link !== undefined && typeof a.link !== 'string'))) throw new Error('清单作者无效');
    if (manifest.dependencies !== undefined && !Array.isArray(manifest.dependencies)) throw new Error('dependencies 必须是数组');
    for (const dependency of manifest.dependencies || []) assertPluginSlug(dependency);
    if (manifest.injects !== undefined && (!manifest.injects || typeof manifest.injects !== 'object' || Array.isArray(manifest.injects))) throw new Error('injects 无效');
    for (const [kind, entry] of Object.entries(manifest.injects || {})) {
        if (!phases.includes(kind)) throw new Error('未知入口类型');
        if (entry != null) safeRelative(entry);
    }
    for (const key of ['icon', 'thumb']) if (manifest[key] != null) safeRelative(manifest[key]);
    // These released manifests omitted their host dependency. Limit the
    // correction to known bytes; the author's on-disk manifest stays intact.
    const rule = legacyPrerequisites[manifest.slug];
    if (rule && source && !manifest.dependencies?.includes(rule.requires)) {
        const digest = source.contents === undefined ? source.sha256 : createHash('sha256').update(source.contents).digest('hex');
        if (rule.manifests.includes(digest)) return { ...manifest, dependencies: [...(manifest.dependencies || []), rule.requires] };
    }
    return manifest;
}

function readManifestIn(realDirectory, wantedSlugs, { optional = false } = {}) {
    let file;
    try {
        file = realPathInside(realDirectory, path.join(realDirectory, 'manifest.json'));
    } catch (error) {
        if (optional && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return;
        throw error;
    }
    // Inspect and read the same open file. O_NONBLOCK also lets fstat reject a FIFO.
    const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
    let contents;
    try {
        const stat = fs.fstatSync(fd);
        if (!stat.isFile() || stat.size > 128 * 1024) throw new Error('清单必须是 128 KiB 以内的普通文件');
        contents = fs.readFileSync(fd, 'utf8');
    } finally { fs.closeSync(fd); }
    const manifest = validateManifest(JSON.parse(contents), { contents });
    if (wantedSlugs && !wantedSlugs.has(manifest.slug.toLowerCase())) return;

    const checked = new Set();
    for (const entry of Object.values(manifest.injects || {}).filter(Boolean)) {
        const target = contained(realDirectory, entry);
        if (checked.has(target)) continue;
        let entryStat;
        try {
            entryStat = fs.statSync(realPathInside(realDirectory, target), { throwIfNoEntry: false });
        } catch (error) {
            if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
        }
        if (!entryStat?.isFile()) throw new Error(`入口不存在：${entry}`);
        checked.add(target);
    }
    return manifest;
}

// Standalone reads (installation, recovery and release) establish a fresh boundary.
function readManifest(directory) {
    return readManifestIn(canonicalPath(directory));
}

function scanPlugins(root, { slug, slugs, within } = {}) {
    const directoryRoot = within ? contained(within, root) : root;
    const boundary = within && canonicalPath(within);
    let realRoot;
    try {
        realRoot = boundary ? realPathInside(boundary, directoryRoot) : canonicalPath(directoryRoot);
    } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        const target = within ? assertRealInside(within, directoryRoot) : directoryRoot;
        fs.mkdirSync(target, { recursive: true });
        realRoot = boundary ? realPathInside(boundary, directoryRoot) : canonicalPath(directoryRoot);
    }
    const targets = slugs ?? (slug === undefined ? undefined : [slug]);
    const wanted = targets && new Set(Array.from(targets, value => value.toLowerCase()));
    const found = [], errors = [];
    for (const entry of fs.readdirSync(realRoot, { withFileTypes: true })) {
        if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
        try {
            // This direct child was enumerated as a directory, not a symlink.
            // Resolving the manifest against this exact boundary also checks its ancestors.
            const directory = path.join(realRoot, entry.name);
            const manifest = readManifestIn(directory, wanted, { optional: true });
            if (manifest) found.push({ path: path.join(directoryRoot, entry.name), manifest });
        } catch (error) { errors.push({ directory: entry.name, message: error.message }); }
    }
    return { found, errors };
}

module.exports = { phases, manifestAuthors, validateManifest, readManifest, scanPlugins };
