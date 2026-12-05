import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const catalogFile = name => JSON.parse(readFileSync(new URL('../catalog/' + name, import.meta.url), 'utf8'));

test('目录中的每个社区项目都有唯一用途分类与简介，维护版沿用项目分类并展示本版功能', () => {
    const directory = catalogFile('directory.json');
    const snapshot = catalogFile('sources.json');
    const catalog = catalogFile('index.json');
    const projects = new Map();
    const categories = new Map();
    for (const { id, label, summaries } of directory) {
        assert.match(id, /^[a-z][a-z0-9-]*$/);
        assert.ok(!categories.has(id) && ![...categories.values()].includes(label), '重复分类：' + id);
        assert.ok(label.trim() && Object.keys(summaries).length, '空分类：' + id);
        categories.set(id, label);
        for (const [repo, summary] of Object.entries(summaries)) {
            assert.ok(!projects.has(repo), '重复收录：' + repo);
            assert.ok(summary.trim() && !summary.includes('\n'), '缺少单行简介：' + repo);
            projects.set(repo, { id, label, summary });
        }
    }
    assert.deepEqual([...projects.keys()].sort(), snapshot.entries.map(entry => entry.repo).sort());
    assert.deepEqual(catalog.categories, directory.map(({ id, label }) => ({ id, label })));
    assert.deepEqual(catalog.plugins.filter(p => p.featured).sort((a,b) => b.featured-a.featured).map(p => p.slug),
        ['telegram_chat','anti_recall']);
    assert.deepEqual(catalog.plugins.filter(item => !item.maintained).map(item => item.repo).sort(), [...projects.keys()].sort());
    for (const plugin of catalog.plugins) {
        if (plugin.maintained && !plugin.repo) {
            assert.equal(plugin.category, categories.get(plugin.categoryId));
            assert.equal(plugin.summary, plugin.description);
            continue;
        }
        const listing = projects.get(plugin.repo);
        assert.ok(listing, '缺少编目记录：' + plugin.id);
        assert.equal(plugin.categoryId, listing.id);
        assert.equal(plugin.category, listing.label);
        assert.equal(plugin.summary, plugin.maintained ? plugin.description : listing.summary);
    }
});
