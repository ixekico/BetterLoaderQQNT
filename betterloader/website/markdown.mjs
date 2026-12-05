import path from 'node:path';

export const text = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[ch]);

export function webLink(href) {
    if (!URL.canParse(href)) return undefined;
    const url = new URL(href);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : undefined;
}

export function link(label, href) {
    const url = webLink(href);
    return url ? `<a href="${text(url)}">${text(label)}</a>` : text(label);
}

// Deliberately small publishing dialect: local prose, not an HTML execution surface.
// Files outside the published handbook remain readable references to the checkout.
export function renderDocument(body, name, docs, outline = []) {
    const lines = body.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n').split('\n');
    const slug = s => s.toLowerCase().trim().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s+/g, '-');
    const used = new Map();
    const renderLink = (label, target) => {
        if (target.startsWith('#')) return `<a href="${text(target)}">${text(label)}</a>`;
        if (URL.canParse(target)) return link(label, target);
        const [ref, hash] = target.split('#');
        const id = path.posix.normalize(path.posix.join(path.posix.dirname(name), ref));
        const doc = docs.get(id);
        if (doc) return `<a href="${text(doc.page)}${hash ? '#' + text(hash) : ''}">${text(label)}</a>`;
        return `${text(label)} <code>${text(target)}</code>`;
    };
    // Match inline tokens in the original, not in the HTML we already escaped.
    function inline(src) {
        let output = '', last = 0;
        const pattern = /\x60([^\x60]+)\x60|\[([^\]]+)\]\(([^\s)]+)\)|\*\*([^*]+)\*\*/g;
        for (const m of src.matchAll(pattern)) {
            output += text(src.slice(last, m.index));
            output += m[1] !== undefined ? `<code>${text(m[1])}</code>` : m[2] !== undefined ? renderLink(m[2], m[3]) : `<strong>${text(m[4])}</strong>`;
            last = m.index + m[0].length;
        }
        return output + text(src.slice(last));
    }
    const html = [];
    const fence = /^\s*(`{3,}|~{3,})/;
    const heading = /^(#{1,6}) +(.+)$/;
    const bullet = /^\s*([-*]|\d+\.)\s+(.+)$/;
    const tableDivider = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/;
    const cells = s => s.trim().replace(/^\||\|$/g, '').split('|').map(v => inline(v.trim()));
    for (let i = 0; i < lines.length;) {
        const line = lines[i++];
        if (!line.trim()) continue;
        const block = line.match(fence);
        if (block) {
            const content = [];
            while (i < lines.length && !lines[i].trimStart().startsWith(block[1])) content.push(lines[i++]);
            i++;
            html.push(`<pre><code>${text(content.join('\n'))}</code></pre>`);
            continue;
        }
        const h = line.match(heading);
        if (h) {
            const key = slug(h[2]), nth = used.get(key) || 0;
            used.set(key, nth + 1);
            const level = h[1].length;
            const anchor = key + (nth ? '-' + nth : '');
            if (level === 2) outline.push({ anchor, label: h[2].replaceAll('`','') });
            html.push(`<h${level} id="${text(anchor)}">${inline(h[2])}</h${level}>`);
            continue;
        }
        const item = line.match(bullet);
        if (item) {
            const ordered = /^\d/.test(item[1]);
            const tag = ordered ? 'ol' : 'ul';
            const items = [item[2]];
            for (; i < lines.length; i++) {
                const next = lines[i].match(bullet);
                if (!next || /^\d/.test(next[1]) !== ordered) break;
                items.push(next[2]);
            }
            const start = ordered && parseInt(item[1], 10) !== 1 ? ` start="${parseInt(item[1], 10)}"` : '';
            html.push(`<${tag}${start}>${items.map(t => `<li>${inline(t)}</li>`).join('')}</${tag}>`);
            continue;
        }
        if (line.includes('|') && tableDivider.test(lines[i] || '')) {
            const headers = cells(line), rows = [];
            i++;
            while (i < lines.length && lines[i].includes('|')) rows.push(cells(lines[i++]));
            html.push(`<div class="table-wrap"><table><thead><tr>${headers.map(h => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
            continue;
        }
        if (line.trim() === '---') { html.push('<hr>'); continue; }
        if (line.startsWith('> ')) {
            const quote = [line.slice(2)]; while (lines[i]?.startsWith('> ')) quote.push(lines[i++].slice(2));
            html.push(`<blockquote>${inline(quote.join(' '))}</blockquote>`);
            continue;
        }
        const paragraph = [line];
        while (i < lines.length && lines[i].trim() && !heading.test(lines[i]) && !fence.test(lines[i]) &&
            !bullet.test(lines[i]) && !lines[i].startsWith('> ') && lines[i] !== '---' && !tableDivider.test(lines[i + 1] || ''))
            paragraph.push(lines[i++]);
        html.push(`<p>${inline(paragraph.join(' '))}</p>`);
    }
    return html.join('\n');
}
