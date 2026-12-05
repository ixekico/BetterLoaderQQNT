import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRightIcon, BracesIcon, Grid2X2Icon, ImageIcon, LayoutPanelLeftIcon, MessageCircleIcon, PaletteIcon, SearchIcon, WrenchIcon, type LucideIcon } from 'lucide-react';
import { HaloInput } from '@/components/ui/halo-input';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { TextureCardContent, TextureCardDescription, TextureCardTitle } from '@/components/ui/texture-card';
import { platformNames, systems, type Category, type Listing } from './model';

const initial = { q: '', category: '', os: '' };
type Filters = typeof initial;
const normalize = (s: string) => s.normalize('NFKC').trim().toLowerCase();
const categoryIcons: Record<string, LucideIcon> = {
    theme: PaletteIcon, interface: LayoutPanelLeftIcon, chat: MessageCircleIcon,
    media: ImageIcon, productivity: WrenchIcon, development: BracesIcon
};

export function Catalog({ rows, categories, interactive, home = false }: { rows: Listing[]; categories: Category[]; interactive: boolean; home?: boolean }) {
    const [filters, setFilters] = useState(initial);
    const input = useRef<HTMLInputElement>(null);
    const directory = useRef<HTMLElement>(null);
    const restored = useRef<Filters | null>(null);
    const usedFilters = useRef(false);
    const filtered = Object.values(filters).some(Boolean);
    const Title = home ? 'h2' : 'h1';
    const Subheading = home ? 'h3' : 'h2';
    useEffect(() => {
        if (!home || !interactive) return;
        if (filtered) usedFilters.current = true;
        const list = directory.current?.querySelector<HTMLElement>('.plugin-grid');
        if (usedFilters.current || !list || !('IntersectionObserver' in window)) return;
        const media = matchMedia('(prefers-reduced-motion: no-preference)');
        const items = Array.from(list.querySelectorAll<HTMLLIElement>(':scope > li'));
        const shown = new WeakSet<Element>();
        const below = new WeakSet<Element>();
        const observer = new IntersectionObserver(entries => {
            if (!media.matches) return;
            let stagger = 0;
            for (const entry of entries) {
                const item = entry.target as HTMLLIElement;
                if (entry.boundingClientRect.top > 0 && entry.intersectionRatio < .24) {
                    below.add(item);
                    if (entry.isIntersecting) item.dataset.cardMotion = 'waiting';
                    else delete item.dataset.cardMotion;
                    continue;
                }
                if (below.has(item) && entry.boundingClientRect.top > window.innerHeight * .48) {
                    item.style.setProperty('--arrival-delay', Math.min(stagger++, 2) * 50 + 'ms');
                    item.dataset.cardMotion = 'arriving';
                } else {
                    delete item.dataset.cardMotion;
                }
                shown.add(item);
                observer.unobserve(item);
            }
        }, { threshold: [0, .24] });
        const settle = (event: Event) => {
            const item = (event.target as Element).closest('li');
            if (!item) return;
            shown.add(item); observer.unobserve(item);
            delete item.dataset.cardMotion;
            item.style.removeProperty('--arrival-delay');
        };
        const reset = () => {
            observer.disconnect();
            for (const item of items) {
                delete item.dataset.cardMotion;
                item.style.removeProperty('--arrival-delay');
            }
        };
        const sync = () => {
            reset();
            if (media.matches) for (const item of items) if (!shown.has(item)) observer.observe(item);
        };
        sync();
        list.addEventListener('focusin', settle);
        list.addEventListener('pointerdown', settle);
        list.addEventListener('animationend', settle);
        media.addEventListener('change', sync);
        return () => {
            reset();
            list.removeEventListener('focusin', settle);
            list.removeEventListener('pointerdown', settle);
            list.removeEventListener('animationend', settle);
            media.removeEventListener('change', sync);
        };
    }, [home, interactive, filtered]);
    const platforms = useMemo(() => [
        { value: '', label: '全部平台' },
        ...[...new Set(rows.flatMap(row => row.platforms))].sort().map(value => ({ value, label: platformNames[value] || value }))
    ], [rows]);
    useEffect(() => {
        function restore() {
            const url = new URL(location.href);
            const offlineFilter = location.protocol === 'file:' && location.hash.startsWith('#?');
            const params = offlineFilter ? new URLSearchParams(url.hash.slice(2)) : url.searchParams;
            // Old bookmarks keep their search, category, platform and focused card.
            if ((params.has('scope') || params.has('state')) && (offlineFilter || url.protocol !== 'file:')) {
                params.delete('scope');
                params.delete('state');
                if (offlineFilter) url.hash = params.size || url.search ? '?' + params : '';
                history.replaceState(null, '', url);
            }
            const next = { ...initial, q: params.get('q') || '' };
            next.category = categories.find(item => item.id === params.get('category'))?.id || '';
            next.os = platforms.find(item => item.value === params.get('os'))?.value || '';
            restored.current = next;
            setFilters(next);
        }
        restore();
        window.addEventListener('popstate', restore);
        window.addEventListener('pageshow', restore);
        return () => { window.removeEventListener('popstate', restore); window.removeEventListener('pageshow', restore); };
    }, [platforms, categories]);
    useEffect(() => {
        if (!interactive || filters !== restored.current) return;
        restored.current = null;
        const target = document.getElementById(location.hash.slice(1));
        if (target?.classList.contains('plugin-card')) {
            target.focus({ preventScroll: true });
            target.scrollIntoView({ block: 'center', behavior: 'instant' });
        } else if (home && window.scrollY === 0 && Object.values(filters).some(Boolean)) {
            directory.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
        }
    }, [home, interactive, filters]);

    function change(next: Filters) {
        setFilters(next);
        const url = new URL(location.href);
        // file: history can replace the fragment but cannot replace the query string.
        const offline = url.protocol === 'file:';
        const params = offline ? new URLSearchParams() : url.searchParams;
        for (const [key, value] of Object.entries(next)) {
            if (value) params.set(key, value); else params.delete(key);
        }
        if (offline && (params.size || url.search)) url.hash = '?' + params;
        else if (home) url.hash = 'plugins';
        else if (offline || url.hash.startsWith('#entry-')) url.hash = '';
        history.replaceState(null, '', url);
    }
    const index = useMemo(() => rows.map(row => ({
        row, terms: normalize([row.searchText, row.summary, systems(row.platforms)].join(' '))
    })).sort((a, b) => b.row.featured - a.row.featured || Number(b.row.maintained) - Number(a.row.maintained)), [rows]);
    const words = normalize(filters.q).split(/\s+/).filter(Boolean);
    const matching = index.filter(({ row, terms }) => words.every(word => terms.includes(word)) &&
        (!filters.os || row.platforms.includes(filters.os))).map(entry => entry.row);
    const counts = new Map<string, number>();
    for (const row of matching) counts.set(row.categoryId, (counts.get(row.categoryId) || 0) + 1);
    const visible = filters.category ? matching.filter(row => row.categoryId === filters.category) : matching;
    const active = categories.find(item => item.id === filters.category);
    const context = new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
    const detailQuery = context.size ? '?' + context : '';

    return <section ref={directory} id="plugins" tabIndex={-1} className="page-width page-section directory" aria-labelledby="catalog-title">
        <div className="directory-heading">
            <Title id="catalog-title">插件目录</Title>
            {interactive && <form role="search" aria-label="搜索插件目录" onSubmit={event => event.preventDefault()}>
                <HaloInput id="plugin-search" ref={input} type="search" aria-label="搜索插件" placeholder="搜索插件名称、用途或标识"
                    leadingSlot={<SearchIcon aria-hidden />} translucent={false} value={filters.q}
                    onChange={event => change({ ...filters, q: event.target.value })} />
            </form>}
        </div>
        <div className="directory-layout">
            {interactive && <aside className="directory-sidebar">
                <Subheading>按用途浏览</Subheading>
                <div role="group" aria-label="插件分类" className="category-menu">
                    {[{ id: '', label: '全部' }, ...categories].map(({ id, label }) => {
                        const Icon = categoryIcons[id] || Grid2X2Icon;
                        return <Button key={id} variant="ghost" feedback={false} type="button" aria-label={label}
                            aria-pressed={id === filters.category} onClick={() => change({ ...filters, category: id })}>
                            <Icon aria-hidden /><span>{label}</span><span className="category-count" aria-hidden>{id ? counts.get(id) || 0 : matching.length}</span>
                        </Button>;
                    })}
                </div>
            </aside>}
            <div className="directory-results">
                <div className="directory-tools">
                    <div className="result-summary">
                        <Subheading>{active?.label || '全部插件'}</Subheading>
                        <span role="status" aria-atomic="true">{filtered ? `${visible.length} / ${rows.length} 项` : `共 ${rows.length} 项`}</span>
                    </div>
                    {interactive && <div className="catalog-filters">
                        <Select items={platforms} value={filters.os} onValueChange={value => change({ ...filters, os: value ?? '' })}>
                            <SelectTrigger aria-label="平台"><SelectValue /></SelectTrigger>
                            <SelectContent alignItemWithTrigger={false}><SelectGroup>
                                {platforms.map(option => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
                            </SelectGroup></SelectContent>
                        </Select>
                    </div>}
                </div>
                {filtered && <Button className="directory-reset" variant="link" size="sm" onClick={() => { change(initial); input.current?.focus(); }}>清除筛选</Button>}
                {visible.length ? <ul role="list" aria-label="插件列表" className="plugin-grid">{visible.map(row =>
                    <li key={row.id}>
                        <a className="plugin-card" id={'entry-' + row.id}
                            href={(home ? 'plugins/' : '') + encodeURIComponent(row.id) + '.html' + detailQuery + '#from-' + (home ? 'home-' : 'catalog-') + encodeURIComponent(row.id)}
                            aria-labelledby={'name-' + row.id} aria-describedby={`summary-${row.id} meta-${row.id}`}>
                            <TextureCardContent className="plugin-body">
                                <div className="plugin-title-line">
                                    <TextureCardTitle id={'name-' + row.id} className="plugin-name">{row.name}</TextureCardTitle>
                                    <ArrowRightIcon className="plugin-arrow" aria-hidden />
                                </div>
                                <TextureCardDescription id={'summary-' + row.id} className="plugin-summary">{row.summary}</TextureCardDescription>
                            </TextureCardContent>
                            <div className="plugin-meta" id={'meta-' + row.id}>
                                <span className="plugin-category">{row.category}</span>
                                {row.version && <span className="plugin-version">{row.version}</span>}
                            </div>
                        </a>
                    </li>)}</ul> : <p className="directory-empty">没有匹配的插件。可以更换关键词或清除筛选。</p>}
            </div>
        </div>
    </section>;
}
