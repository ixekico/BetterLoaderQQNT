import { useEffect, useState, type MouseEvent } from 'react';
import { ChevronDownIcon, DownloadIcon } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { MenubarMenu, MenubarTrigger, MenubarContent, MenubarItem } from '@/components/smoothui/menubar/index';
import { Table, TableBody, TableCell, TableHead, TableRow } from '@/components/ui/table';
import type { DirectoryPage } from './directory-page';
import { AppearanceMenu } from './appearance-menu';
import { fileSize, statusNames, systems, type Book, type Download, type Plugin, type SiteData } from './model';

const userPage = 'docs/user.html';

function browsePlugins(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const list = document.getElementById('plugins');
    if (!list) return;
    event.preventDefault();
    // A file: URL already uses its fragment to remember local filters.
    if (location.hash !== '#plugins' && !(location.protocol === 'file:' && location.hash.startsWith('#?'))) {
        history.pushState(null, '', '#plugins');
    }
    list.focus({ preventScroll: true });
    list.scrollIntoView({ block: 'start', behavior: event.detail > 0 && matchMedia('(prefers-reduced-motion: no-preference)').matches ? 'smooth' : 'instant' });
}

function PluginPage({ item, local, guide }: { item: Plugin; local?: Download; guide?: Book }) {
    const [context, setContext] = useState({ catalog: 'index.html', suffix: '' });
    useEffect(() => {
        // The destination is always our catalog. Carry the active discovery filters.
        const origin = /^#from-(catalog|home)-([a-z0-9][a-z0-9._-]*)$/i.exec(location.hash);
        if (!origin) return;
        const source = new URLSearchParams(location.search), filters = new URLSearchParams();
        for (const key of ['q', 'category', 'os']) {
            const value = source.get(key);
            if (value) filters.set(key, value);
        }
        const query = filters.size ? '?' + filters : '';
        const catalogPage = origin[1] === 'home' ? '../index.html' : 'index.html';
        setContext({ catalog: catalogPage + query + '#entry-' + origin[2], suffix: query + origin[0] });
    }, []);
    const chapter = (label: string) => {
        const heading = guide?.outline.find(h => h.label === label);
        return '../' + userPage + (heading ? '#' + encodeURIComponent(heading.anchor) : '');
    };
    const facts = [
        ['插件标识', item.slug], ['分类', item.category],
        ['作者', item.authors?.map(a => typeof a === 'string' ? a : a.name).join('、')],
        ['许可', item.license], ['入口', item.entrypoints?.join('、')], ['清单', statusNames[item.status] || statusNames.pending]
    ];
    const delivery = item.delivery?.url && item.delivery.url !== item.source ? item.delivery : undefined;
    const upstreamLabel = delivery?.kind === 'release' ? '上游发布页' : '浏览分支源码';
    const version = [local ? '维护版' : '社区版', item.version].filter(Boolean).join(' ');
    return <article className="page-width page-section">
        <div className="max-w-3xl">
            <a className="inline-link" href={context.catalog}>返回插件目录</a>
            <h1 className="mt-6">{item.name}</h1>
            <p className="lead">{item.summary}</p>
            <p className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
                <span>{version}</span>
                {item.platforms?.length ? <span>{systems(item.platforms)}</span> : null}
            </p>
            {item.marketName && <p className="mt-5">在 QQ 设置的插件市场搜索「{item.marketName}」，点击安装。</p>}
            <section className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3" aria-label="获取插件">
                {item.marketName ? <>
                    <a className="inline-link" href={chapter('从插件市场安装')}>安装指南</a>
                    {local && <Button render={<a href={'../downloads/' + local.filename} download />} nativeButton={false} role="link"><DownloadIcon aria-hidden />下载 ZIP · {fileSize(local.bytes)}</Button>}
                    {item.featuredArchive && <Button render={<a href={item.featuredArchive} />} nativeButton={false} role="link"><DownloadIcon aria-hidden />下载原版 ZIP</Button>}
                </> : !item.marketReason && item.pack?.sourceUrl ? <>
                    <Button render={<a href={item.pack.sourceUrl} />} nativeButton={false} role="link"><DownloadIcon aria-hidden />获取上游 ZIP · {fileSize(item.pack.inputBytes)}</Button>
                    <a className="inline-link" href={chapter('从上游 ZIP 制作本地包')}>本地打包指南</a>
                </> : (delivery?.url || item.source) && <Button render={<a href={delivery?.url || item.source} />} nativeButton={false} role="link">{delivery ? upstreamLabel : '前往源仓库'}</Button>}
            </section>
            {item.scopedPorts.map(port => <p className="mt-3" key={port.name}>
                在 QQ 插件市场搜索「<a className="inline-link" href={chapter('从插件市场安装')}>{port.name}</a>」。{port.description}
            </p>)}
            {item.variants.length > 0 && <p className="mt-5 flex flex-wrap items-baseline gap-x-3 gap-y-1"><span>其他版本</span>
                {item.variants.map(v => <a key={v.id} className="inline-link" href={encodeURIComponent(v.id) + '.html' + context.suffix}>
                    {[v.maintained ? '维护版' : '社区版', v.version].filter(Boolean).join(' ')}
                </a>)}
            </p>}
            <details className="mt-8 border-y border-border">
                <summary className="cursor-pointer py-4 font-semibold">技术资料</summary>
                <Table wrap aria-label="插件信息"><TableBody>
                    {facts.filter(([,value]) => value).map(([label,value]) => <TableRow key={label}><TableHead scope="row">{label}</TableHead><TableCell>{value}</TableCell></TableRow>)}
                    {!!item.dependencies.length && <TableRow><TableHead scope="row">依赖插件</TableHead><TableCell>
                        <ul>{item.dependencies.map(dep => <li key={dep.slug}>{dep.id ? <a className="inline-link" href={encodeURIComponent(dep.id) + '.html' + context.suffix}>{dep.slug}</a> : dep.slug}</li>)}</ul>
                    </TableCell></TableRow>}
                    {item.maintainedSource && <TableRow><TableHead scope="row">维护版源码</TableHead><TableCell><a className="inline-link" href={'../downloads/' + item.maintainedSource} download>下载项目源码</a></TableCell></TableRow>}
                    {item.repo && <TableRow><TableHead scope="row">上游仓库</TableHead><TableCell>{item.source
                        ? <a className="inline-link" href={item.source}>{item.repo}</a> : item.repo}</TableCell></TableRow>}
                    {item.sha && item.source && <TableRow><TableHead scope="row">上游基线</TableHead><TableCell><a className="inline-link" href={item.source + '/commit/' + encodeURIComponent(item.sha)}>查看提交</a></TableCell></TableRow>}
                    {delivery && item.pack && <TableRow><TableHead scope="row">上游版本</TableHead><TableCell><a className="inline-link" href={delivery.url}>{upstreamLabel}</a></TableCell></TableRow>}
                </TableBody></Table>
                {item.description && item.status !== 'unavailable' && item.description !== item.summary && <p className="my-4 text-sm">作者说明 · {item.description}</p>}
                {item.note && !item.maintained && <p className="my-4 text-sm text-muted-foreground">{item.note}</p>}
                {!item.marketName && item.marketReason && <p className="my-4 text-sm text-muted-foreground">{item.marketReason}</p>}
            </details>
        </div>
    </article>;
}

export function Site({ base, brandUrl, books, sourceFile, repositoryUrl, content, DirectoryView }: SiteData & { DirectoryView?: typeof DirectoryPage }) {
    const [interactive, setInteractive] = useState(false);
    const chapters = content.kind === 'book' && content.book.outline.map(h =>
        <a key={h.anchor} href={'#' + encodeURIComponent(h.anchor)}>{h.label}</a>);
    useEffect(() => { setInteractive(true); }, []);
    useEffect(() => {
        if (content.kind !== 'home') return;
        if (location.hash === '#install') {
            location.replace(new URL('docs/install.html', location.href).href);
            return;
        }
        const params = new URLSearchParams(location.hash.slice(1));
        const slug = params.get('plugin') || params.get('ring') || (location.hash.startsWith('#plugin-') && location.hash.slice(8));
        if (slug) {
            const url = new URL('plugins/index.html', location.href);
            url.searchParams.set('q', slug);
            location.replace(url.href);
        }
    }, [content.kind]);
    return <>
        <a className="skip" href="#main">跳至正文</a>
        <header className="site-header"><div className="page-width flex min-h-16 items-center justify-between gap-2">
            <a href={base + 'index.html'} className="brand" aria-label="BetterLoaderQQNT 首页"><img className="brand-mark" src={brandUrl} alt="" width="28" height="28" />BetterLoader<span className="hidden sm:inline">QQNT</span></a>
            <nav aria-label="主导航" className="flex items-center gap-2">
                <a className={buttonVariants({ variant: 'ghost' })} href={content.kind === 'home' ? '#plugins' : base + 'plugins/index.html'}
                    onClick={content.kind === 'home' ? browsePlugins : undefined} aria-current={content.kind === 'catalog' ? 'page' : undefined}>插件目录</a>
                {interactive ? <MenubarMenu modal={false}>
                    <MenubarTrigger className="min-h-11" openOnHover delay={160} closeDelay={220}>文档<ChevronDownIcon className="ms-1 size-4" aria-hidden /></MenubarTrigger>
                    <MenubarContent align="end">{books.map(book => <MenubarItem key={book.page} nativeButton={false} render={<a href={base + 'docs/' + book.page} />}>{book.title}</MenubarItem>)}</MenubarContent>
                </MenubarMenu> : <a className={buttonVariants({ variant: 'outline' })} href={base + userPage}>文档</a>}
                {interactive && <AppearanceMenu />}
            </nav>
        </div></header>
        <main id="main" tabIndex={-1}>
            {'rows' in content && DirectoryView && <DirectoryView content={content} interactive={interactive} onBrowse={browsePlugins} />}
            {content.kind === 'plugin' && <PluginPage item={content.item} local={content.local} guide={books.find(book => 'docs/' + book.page === userPage)} />}
            {content.kind === 'book' && <div className="page-width page-section book-layout">
                <nav className="side-links" aria-label="手册列表">{books.map(book =>
                    <a key={book.page} aria-current={book.page === content.book.page ? 'page' : undefined} href={book.page}>{book.title}</a>)}</nav>
                <div className="book-content">
                    <details className="mobile-chapters">
                        <summary>本页章节</summary>
                        <nav aria-label="本页目录">{chapters}</nav>
                    </details>
                    <article className="prose" dangerouslySetInnerHTML={{ __html: content.article }} />
                </div>
                <nav className="side-links chapters" aria-label="本页目录">{chapters}</nav>
            </div>}
        </main>
        <footer className="page-width site-footer"><nav aria-label="项目资源">
            <a href={repositoryUrl}>GitHub 仓库</a>
            {sourceFile && <a download href={base + 'downloads/' + sourceFile}>下载源码</a>}
            <a href="https://github.com/LiteLoaderQQNT/LiteLoaderQQNT">致谢 LiteLoaderQQNT</a>
        </nav></footer>
    </>;
}
