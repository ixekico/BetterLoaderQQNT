const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { assertRealInside } = require('./paths.js');
const { receiptName } = require('./plugin-package.js');
const releases = require('./legacy-settings/index.json');

// Plan the entire change before altering a staged payload. A different build or a
// locally edited file keeps its own implementation. Package receipts remain valid.
function legacySettingsEdits(directory, { slug, version }) {
    if (!Object.hasOwn(releases, slug)) return [];
    const release = releases[slug];
    if (release.version !== version || fs.existsSync(path.join(directory, receiptName))) return [];
    const inputs = new Map();
    for (const [name, expected] of Object.entries(release.files)) {
        const file = assertRealInside(directory, path.join(directory, name));
        const stat = fs.lstatSync(file, { throwIfNoEntry: false });
        if (!stat?.isFile() || stat.size !== expected.bytes) return [];
        const bytes = fs.readFileSync(file);
        if (createHash('sha256').update(bytes).digest('hex') !== expected.sha256) return [];
        inputs.set(name, { file, bytes });
    }
    const resources = path.join(__dirname, 'legacy-settings');
    const edits = [];
    for (const [name, asset] of Object.entries(release.assets || {})) {
        const file = assertRealInside(directory, path.join(directory, name));
        if (fs.lstatSync(file, {throwIfNoEntry:false})) return [];
        edits.push({ file, text:fs.readFileSync(path.join(__dirname, '..', asset),'utf8') });
    }
    const { parsePatch, applyPatch } = require('diff');
    const patches = parsePatch(fs.readFileSync(path.join(resources, slug + '.patch'), 'utf8'));
    for (const patch of patches) {
        const input = inputs.get(patch.oldFileName);
        if (!input || patch.newFileName !== patch.oldFileName) throw new Error('修复清单与文件不符：' + slug);
        const text = applyPatch(input.bytes.toString('utf8'), patch);
        if (text === false) throw new Error('无法应用已核对的插件修复：' + slug);
        edits.push({ file: input.file, text });
        inputs.delete(patch.oldFileName);
    }
    if (inputs.size) throw new Error('插件修复缺少文件：' + slug);
    return edits;
}

module.exports = { legacySettingsEdits };
